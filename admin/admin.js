/* PRIME owner dashboard. Only the public publishable key belongs in browser code. */
(() => {
  const SUPABASE_URL = "https://dtsptsaqetbzpscjhzki.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_b1OKeUHvXoqxcIVscMReuQ_4ieB9Iqo";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const $ = (id) => document.getElementById(id);
  let pendingFactorId = null, pendingChallengeId = null, enrolment = false, currentUser = null;
  const show = (id) => $(id).classList.remove("hidden");
  const hide = (id) => $(id).classList.add("hidden");
  const message = (id, text, bad=false) => { const el=$(id); el.textContent=text; el.className=text ? "notice"+(bad?" error":"") : ""; };
  const safe = (v) => String(v ?? "");
  const formatError = (e) => e?.message || "Something went wrong. Please try again.";
  async function ensureMfa() {
    const { data: assurance, error: assuranceError } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw assuranceError;
    if (assurance.currentLevel === "aal2") return true;
    const { data: factorsData, error: factorsError } = await db.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const verified = (factorsData.totp || []).find(f => f.status === "verified");
    show("mfaPanel"); hide("loginPanel"); hide("appPanel");
    if (!verified) {
      /* Remove any abandoned, unverified enrolments so exposed setup keys cannot be reused. */
      for (const factor of (factorsData.totp || []).filter(f => f.status === "unverified")) {
        const { error: cleanupError } = await db.auth.mfa.unenroll({ factorId: factor.id });
        if (cleanupError) throw cleanupError;
      }
    }
    if (verified) {
      enrolment = false; pendingFactorId = verified.id;
      $("mfaInstructions").textContent = "Enter the code from your authenticator app to complete owner sign-in.";
    } else {
      enrolment = true;
      const { data, error } = await db.auth.mfa.enroll({factorType:"totp", friendlyName:"PRIME Owner Authenticator"});
      if (error) throw error;
      pendingFactorId = data.id;
      $("mfaInstructions").textContent = "Set up an authenticator app for your owner account.";
      $("secretText").textContent = "Setup key: " + data.totp.secret + " (keep this private).";
      $("qr").replaceChildren();
      if (window.QRCode && typeof window.QRCode === "function") {
        new window.QRCode($("qr"), {text:data.totp.uri, width:210, height:210, correctLevel:window.QRCode.CorrectLevel.M});
      } else {
        $("qr").textContent = "QR code could not load. Use the setup key below in your authenticator app.";
      }
      show("enrolArea");
    }
    return false;
  }
  async function finishMfa(code) {
    if (enrolment) {
      const {data:challenge,error:challengeError}=await db.auth.mfa.challenge({factorId:pendingFactorId});
      if(challengeError) throw challengeError;
      const {error}=await db.auth.mfa.verify({factorId:pendingFactorId,challengeId:challenge.id,code});
      if(error) throw error;
    } else {
      const {data:challenge,error:challengeError}=await db.auth.mfa.challenge({factorId:pendingFactorId});
      if(challengeError) throw challengeError;
      const {error}=await db.auth.mfa.verify({factorId:pendingFactorId,challengeId:challenge.id,code});
      if(error) throw error;
    }
    const {data,error}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if(error) throw error;
    if(data.currentLevel!=="aal2") throw new Error("Authenticator verification did not reach the required security level. Please try again.");
    $("mfaCode").value="";
    /* Keep the MFA panel visible until owner permissions and dashboard data load successfully. */
    await openDashboard();
    hide("enrolArea");
  }
  async function openDashboard() {
    const {data:{user},error:userError}=await db.auth.getUser();
    if(userError || !user) throw userError || new Error("Please sign in again.");
    currentUser=user;
    const {data:staff,error}=await db.from("prime_staff").select("role,active").eq("user_id",user.id).maybeSingle();
    if(error) throw error;
    if(!staff || !staff.active || !["owner","editor"].includes(staff.role)) {
      await db.auth.signOut(); throw new Error("This account is not authorised for the PRIME dashboard. Contact the owner.");
    }
    $("signedInAs").textContent=user.email+" · "+staff.role;
    hide("loginPanel");hide("mfaPanel");show("appPanel");
    await Promise.all([loadProperties(),loadEnquiries()]);
  }
  async function loadProperties() {
    const {data,error}=await db.from("properties").select("id,title,transaction,property_type,location,price_label,size_value,size_unit,description,status,created_at").order("created_at",{ascending:false});
    if(error) throw error;
    $("propertyCount").textContent=data.length;
    const host=$("propertiesList");host.replaceChildren();
    if(!data.length){host.textContent="No property records yet. Add your first listing.";return;}
    data.forEach(p=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=p.title;card.append(h);
      const detail=document.createElement("p");detail.className="small";detail.textContent=[p.location,p.transaction==="sale"?"For sale":"For rent",p.property_type,p.price_label,p.status].filter(Boolean).join(" · ");card.append(detail);
      const desc=document.createElement("p");desc.textContent=p.description||"";card.append(desc);
      const actions=document.createElement("div");actions.className="actions";
      const toggle=document.createElement("button");toggle.className="light";toggle.textContent=p.status==="published"?"Unpublish":"Publish";
      toggle.addEventListener("click",async()=>{toggle.disabled=true;const next=p.status==="published"?"draft":"published";const {error}=await db.from("properties").update({status:next}).eq("id",p.id);if(error)alert(formatError(error));await loadProperties();});
      const edit=document.createElement("button");edit.className="secondary";edit.textContent="Edit";edit.addEventListener("click",()=>editProperty(p));
      actions.append(toggle,edit);card.append(actions);host.append(card);
    });
  }
  function editProperty(p) {
    $("title").value=p.title;$("transaction").value=p.transaction;$("propertyType").value=p.property_type;$("location").value=p.location;$("price").value=p.price_label;$("size").value=p.size_value??"";$("sizeUnit").value=p.size_unit||"m²";$("description").value=p.description||"";$("status").value=p.status;
    $("propertyForm").dataset.editId=p.id;activateTab("add");$("propertyMessage").textContent="Editing: "+p.title;
  }
  async function loadEnquiries() {
    const {data,error}=await db.from("enquiries").select("id,customer_name,phone,email,message,status,created_at").order("created_at",{ascending:false}).limit(100);
    if(error) throw error;
    $("enquiryCount").textContent=data.length;
    const host=$("enquiriesList");host.replaceChildren();
    if(!data.length){host.textContent="No customer enquiries yet.";return;}
    data.forEach(e=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=e.customer_name+" · "+e.phone;card.append(h);
      const details=document.createElement("p");details.className="small";details.textContent=[e.email,e.status,new Date(e.created_at).toLocaleString()].filter(Boolean).join(" · ");card.append(details);
      const body=document.createElement("p");body.textContent=e.message||"";card.append(body);
      const select=document.createElement("select");["new","contacted","viewing","closed"].forEach(s=>{const o=document.createElement("option");o.value=s;o.textContent=s;o.selected=s===e.status;select.append(o);});
      select.addEventListener("change",async()=>{const {error}=await db.from("enquiries").update({status:select.value}).eq("id",e.id);if(error){alert(formatError(error));select.value=e.status;}});card.append(select);host.append(card);
    });
  }
  function activateTab(tab) {
    ["properties","enquiries","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
    document.querySelectorAll("[data-tab]").forEach(b=>{b.classList.toggle("active",b.dataset.tab===tab);b.classList.toggle("light",b.dataset.tab!==tab);});
  }
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();message("loginMessage","Signing in…");
    const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
    if(error){message("loginMessage",formatError(error),true);return;}
    try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(err){hide("mfaPanel");hide("appPanel");show("loginPanel");message("loginMessage","Sign-in succeeded, but the dashboard could not load: "+formatError(err),true);}
  });
  $("mfaForm").addEventListener("submit",async e=>{e.preventDefault();message("mfaMessage","Verifying…");try{await finishMfa($("mfaCode").value.trim());}catch(err){message("mfaMessage",formatError(err),true);}});
  $("propertyForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget;const editId=form.dataset.editId;
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId?await db.from("properties").update(payload).eq("id",editId):await db.from("properties").insert(payload);
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    delete form.dataset.editId;form.reset();message("propertyMessage","Property saved successfully.");activateTab("properties");await loadProperties();
  });
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();