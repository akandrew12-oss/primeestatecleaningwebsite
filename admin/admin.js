/* PRIME owner dashboard. Only the public publishable key belongs in browser code. */
(() => {
  const SUPABASE_URL = "https://dtsptsaqetbzpscjhzki.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_b1OKeUHvXoqxcIVscMReuQ_4ieB9Iqo";
  const PHOTO_BUCKET = "prime-property-photos";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const $ = (id) => document.getElementById(id);
  let pendingFactorId = null, enrolment = false, currentUser = null, currentPhotoPropertyId = null, enquiryRecords = [], propertyRecords = [], viewingRecords = [], dealRecords = [];
  const show = (id) => $(id).classList.remove("hidden");
  const hide = (id) => $(id).classList.add("hidden");
  const message = (id, text, bad=false) => { const el=$(id); el.textContent=text; el.className=text ? "notice"+(bad?" error":"") : ""; };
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
    const {data:challenge,error:challengeError}=await db.auth.mfa.challenge({factorId:pendingFactorId});
    if(challengeError) throw challengeError;
    const {error}=await db.auth.mfa.verify({factorId:pendingFactorId,challengeId:challenge.id,code});
    if(error) throw error;
    const {data,error:levelError}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if(levelError) throw levelError;
    if(data.currentLevel!=="aal2") throw new Error("Authenticator verification did not reach the required security level. Please try again.");
    $("mfaCode").value="";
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
    $("dealDate").value=localDateKey();
    await Promise.all([loadProperties(),loadEnquiries(),loadViewings().catch(error=>{ $("viewingCount").textContent="—"; message("viewingMessage","Database setup required: confirm migrations 007_property_viewings.sql and 008_link_viewings_to_enquiries.sql have both been run in the Supabase SQL Editor, then refresh this section.",true); console.error(error); }),loadDeals().catch(error=>{message("dealMessage","Database setup required: run supabase/migrations/009_completed_property_deals.sql in the Supabase SQL Editor, then refresh this section. "+formatError(error),true); console.error(error);})]);
  }

  function localDateKey(value=new Date()) {
    const d=value instanceof Date?value:new Date(value);
    return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  }

  function renderDailyActivity() {
    const today=localDateKey();
    const todaysEnquiries=enquiryRecords.filter(e=>localDateKey(e.created_at)===today);
    const todaysViewings=viewingRecords.filter(v=>localDateKey(v.viewing_at)===today);
    const due=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome));
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome));
    $("dailyActivityDate").textContent="Today · "+new Date().toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})+" (Lusaka local time)";
    const metrics=$("dailyActivityMetrics");metrics.replaceChildren();
    [["New enquiries today",todaysEnquiries.length,"enquiries"],["Property viewings today",todaysViewings.length,"viewings"],["Follow-ups due",due.length,"due"],["Offers / negotiations",offers.length,"offers"]].forEach(([label,value,kind])=>{
      const card=document.createElement("div");card.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      const action=document.createElement("button");action.type="button";action.className="light";action.textContent=kind==="enquiries"?"Open enquiries":kind==="viewings"?"Open today's viewings":kind==="due"?"Open due follow-ups":"Open viewing records";
      action.addEventListener("click",()=>{
        if(kind==="enquiries")activateTab("enquiries");
        else {activateTab("viewings");$("viewingFollowUpFilter").value=kind==="due"?"due":"all";renderViewings();}
        if(kind==="viewings"){$("viewingFollowUpFilter").value="all";renderViewings();}
        (kind==="enquiries"?$("enquiriesView"):$("viewingsView")).scrollIntoView({behavior:"smooth",block:"start"});
      });
      card.append(name,count,action);metrics.append(card);
    });
    const feed=$("dailyActivityFeed");feed.replaceChildren();
    const heading=document.createElement("h3");heading.textContent="Today's enquiries and viewings";feed.append(heading);
    const events=[
      ...todaysEnquiries.map(e=>({time:new Date(e.created_at),label:"Enquiry · "+e.customer_name,detail:e.property_title||"General enquiry",tab:"enquiries"})),
      ...todaysViewings.map(v=>({time:new Date(v.viewing_at),label:"Viewing · "+v.client_name,detail:propertyRecords.find(p=>p.id===v.property_id)?.title||"Property viewing",tab:"viewings"}))
    ].sort((a,b)=>b.time-a.time);
    if(!events.length){const empty=document.createElement("p");empty.className="small";empty.textContent="No enquiries or viewings recorded today yet. New activity will appear here as it is saved.";feed.append(empty);}
    events.slice(0,8).forEach(event=>{
      const row=document.createElement("div");row.className="item";
      const title=document.createElement("strong");title.textContent=event.label;
      const detail=document.createElement("p");detail.className="small";detail.textContent=event.detail+" · "+event.time.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
      row.append(title,detail);feed.append(row);
    });
  }

  function renderBusinessOverview() {
    const host=$("businessOverviewMetrics"), notes=$("businessOverviewNotes");
    if(!host||!notes) return;
    const published=propertyRecords.filter(p=>p.status==="published").length;
    const drafts=propertyRecords.filter(p=>p.status!=="published").length;
    const forSale=propertyRecords.filter(p=>p.status==="published"&&p.transaction==="sale").length;
    const forRent=propertyRecords.filter(p=>p.status==="published"&&p.transaction==="rent").length;
    const website=enquiryRecords.filter(e=>(e.source||"website")==="website").length;
    const whatsapp=enquiryRecords.filter(e=>e.source==="whatsapp").length;
    const newCount=enquiryRecords.filter(e=>(e.status||"new")==="new").length;
    const contacted=enquiryRecords.filter(e=>e.status==="contacted").length;
    const arranged=enquiryRecords.filter(e=>e.status==="viewing").length;
    const closed=enquiryRecords.filter(e=>e.status==="closed").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const commissionByCurrency={};
    dealRecords.forEach(d=>{if(d.commission_received!==null&&d.commission_received!==undefined){const c=d.currency||"ZMW";commissionByCurrency[c]=(commissionByCurrency[c]||0)+(Number(d.commission_received)||0);}});
    const metrics=[
      ["Published listings",published],
      ["Draft listings",drafts],
      ["Published for sale",forSale],
      ["Published for rent",forRent],
      ["Website enquiries",website],
      ["WhatsApp enquiries",whatsapp],
      ["Offers / negotiations",offers],
      ["Viewings marked successful",successful],
      ["Completed transactions recorded",dealRecords.length],
      ...Object.entries(commissionByCurrency).map(([currency,amount])=>["PRIME commission actually received ("+currency+")",dealMoney(amount,currency)])
    ];
    host.replaceChildren();
    metrics.forEach(([label,value])=>{
      const card=document.createElement("div");card.className="item";
      const title=document.createElement("div");title.className="small";title.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      card.append(title,count);host.append(card);
    });
    notes.textContent="Enquiry pipeline (latest "+enquiryRecords.length+" records loaded): "+newCount+" new · "+contacted+" contacted · "+arranged+" viewings arranged · "+closed+" closed. Viewing outcomes are based on "+viewingRecords.length+" recorded client viewings. Completed transactions come from the separate deal register ("+dealRecords.length+" records); a closed enquiry or successful viewing is not automatically counted as a completed sale or rental.";
    const priority=$("enquiryPriorityList");
    if(priority){
      priority.replaceChildren();
      const waiting=enquiryRecords.filter(e=>(e.status||"new")==="new").sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
      if(!waiting.length){
        const empty=document.createElement("p");empty.className="small";empty.textContent="No new enquiries are currently waiting for a response.";priority.append(empty);
      } else {
        waiting.slice(0,5).forEach(e=>{
          const card=document.createElement("div");card.className="item";
          const age=Math.max(0,Math.floor((Date.now()-new Date(e.created_at).getTime())/86400000));
          const title=document.createElement("strong");title.textContent=e.customer_name+" · "+e.phone;
          const detail=document.createElement("p");detail.className="small";
          detail.textContent=(e.property_title||"General enquiry")+" · Received "+new Date(e.created_at).toLocaleString()+" · "+(age===0?"Received today":age+" day(s) waiting");
          const action=document.createElement("button");action.type="button";action.className="light";action.textContent="Mark contacted";
          action.addEventListener("click",async()=>{
            action.disabled=true;action.textContent="Updating…";
            const {error}=await db.from("enquiries").update({status:"contacted"}).eq("id",e.id);
            if(error){action.disabled=false;action.textContent="Mark contacted";alert(formatError(error));return;}
            await loadEnquiries();
          });
          card.append(title,detail,action);priority.append(card);
        });
      }
    }
  }

  function renderProperties() {
    const query=$("propertySearch").value.trim().toLowerCase();
    const statusFilter=$("propertyStatusFilter").value;
    const transactionFilter=$("propertyTransactionFilter").value;
    const filtered=propertyRecords.filter(p=>{
      const searchable=[p.title,p.location,p.description,p.property_type,p.price_label].filter(Boolean).join(" ").toLowerCase();
      return (!query||searchable.includes(query))&&(statusFilter==="all"||p.status===statusFilter)&&(transactionFilter==="all"||p.transaction===transactionFilter);
    });
    $("propertyFilterSummary").textContent="Showing "+filtered.length+" of "+propertyRecords.length+" property records.";
    const host=$("propertiesList");host.replaceChildren();
    if(!filtered.length){host.textContent=propertyRecords.length?"No properties match these filters.":"No property records yet. Add your first listing.";return;}
    filtered.forEach(p=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=p.title;card.append(h);
      const detail=document.createElement("p");detail.className="small";detail.textContent=[p.location,p.transaction==="sale"?"For sale":"For rent",p.property_type,p.bedrooms!=null?p.bedrooms+" bedrooms":null,p.bathrooms!=null?p.bathrooms+" bathrooms":null,p.price_label,p.status==="published"?"Published":"Draft"].filter(Boolean).join(" · ");card.append(detail);
      const propertyViewings=viewingRecords.filter(v=>v.property_id===p.id);const viewingStat=document.createElement("p");viewingStat.className="small";viewingStat.textContent="Recorded viewings: "+propertyViewings.length+" · Interested: "+propertyViewings.filter(v=>v.interest_level==="interested").length+" · Offers: "+propertyViewings.filter(v=>v.outcome==="offer_made"||v.outcome==="negotiating").length;card.append(viewingStat);
      const desc=document.createElement("p");desc.textContent=p.description||"";card.append(desc);
      if(p.created_at){const created=document.createElement("p");created.className="small";created.textContent="Added "+new Date(p.created_at).toLocaleDateString();card.append(created);}
      const actions=document.createElement("div");actions.className="actions";
      const toggle=document.createElement("button");toggle.className="light";toggle.textContent=p.status==="published"?"Unpublish":"Publish";
      toggle.addEventListener("click",async()=>{toggle.disabled=true;const next=p.status==="published"?"draft":"published";const {error}=await db.from("properties").update({status:next}).eq("id",p.id);if(error)alert(formatError(error));await loadProperties();});
      const edit=document.createElement("button");edit.className="secondary";edit.textContent="Edit";edit.addEventListener("click",()=>editProperty(p));
      actions.append(toggle,edit);
      if(p.status==="published"){const view=document.createElement("a");view.href="../#properties";view.target="_blank";view.rel="noopener";view.textContent="View public listings";view.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(view);}
      card.append(actions);host.append(card);
    });
  }

  async function loadProperties() {
    const {data,error}=await db.from("properties").select("id,title,transaction,property_type,location,price_label,size_value,size_unit,bedrooms,bathrooms,description,status,created_at").order("created_at",{ascending:false});
    if(error) throw error;
    propertyRecords=data||[];
    $("propertyCount").textContent=propertyRecords.length;
    renderProperties();
    populateViewingPropertyOptions();
    populateDealOptions();
    renderViewingReport();
    renderBusinessOverview();
  }

  function editProperty(p) {
    $("title").value=p.title;$("transaction").value=p.transaction;$("propertyType").value=p.property_type;$("location").value=p.location;$("price").value=p.price_label;$("size").value=p.size_value??"";$("sizeUnit").value=p.size_unit||"m²";$("bedrooms").value=p.bedrooms??"";$("bathrooms").value=p.bathrooms??"";$("description").value=p.description||"";$("status").value=p.status;
    $("propertyForm").dataset.editId=p.id;
    $("propertyMessage").textContent="Editing: "+p.title;
    currentPhotoPropertyId=p.id;show("photoPanel");
    message("photoMessage","Loading property photographs…");
    loadPropertyPhotos(p.id).catch(e=>message("photoMessage",formatError(e),true));
    activateTab("add");
  }

  async function loadPropertyPhotos(propertyId) {
    currentPhotoPropertyId=propertyId;
    const host=$("propertyPhotoList");host.replaceChildren();
    const {data,error}=await db.from("property_photos").select("id,storage_path,alt_text,display_order").eq("property_id",propertyId).order("display_order",{ascending:true});
    if(error) throw error;
    message("photoMessage","");
    if(!data?.length){host.textContent="No photographs uploaded yet.";return;}
    data.forEach((photo,index)=>{
      const card=document.createElement("div");card.className="item";
      const image=document.createElement("img");
      image.src=db.storage.from(PHOTO_BUCKET).getPublicUrl(photo.storage_path).data.publicUrl;
      image.alt=photo.alt_text||"Property photograph "+(index+1);
      image.style.width="100%";image.style.aspectRatio="4 / 3";image.style.objectFit="cover";image.style.borderRadius="8px";
      const caption=document.createElement("p");caption.className="small";caption.textContent=index===0?"Main photograph":"Photograph "+(index+1);
      const remove=document.createElement("button");remove.type="button";remove.className="light";remove.textContent="Remove photo";
      remove.addEventListener("click",async()=>{
        if(!confirm("Remove this photograph from the property?")) return;
        remove.disabled=true;
        const {error:deleteError}=await db.functions.invoke("manage-property-photos",{body:{action:"delete",photo_id:photo.id}});
        if(deleteError){remove.disabled=false;message("photoMessage",await functionError(deleteError),true);return;}
        message("photoMessage","Photograph removed.");
        await loadPropertyPhotos(propertyId);
      });
      card.append(image,caption,remove);host.append(card);
    });
  }

  async function functionError(error) {
    try { if(error.context) { const body=await error.context.json(); if(body?.error) return body.error; } } catch {}
    return formatError(error);
  }

  async function uploadPropertyPhotos() {
    const input=$("propertyPhotos");
    if(!currentPhotoPropertyId){message("photoMessage","Save the property first, then upload its photographs.",true);return;}
    const files=Array.from(input.files||[]);
    if(!files.length){message("photoMessage","Choose at least one photograph first.",true);return;}
    if(files.length>10){message("photoMessage","Select no more than 10 photographs in one upload.",true);return;}
    const formData=new FormData();formData.append("property_id",currentPhotoPropertyId);
    files.forEach(file=>formData.append("photos",file,file.name));
    $("uploadPhotos").disabled=true;message("photoMessage","Uploading photographs securely…");
    try {
      // Use native fetch for multipart uploads. This avoids SDK-added headers
      // and lets the browser set the multipart boundary automatically.
      const {data:sessionData,error:sessionError}=await db.auth.getSession();
      if(sessionError) throw sessionError;
      const accessToken=sessionData.session?.access_token;
      if(!accessToken) throw new Error("Your sign-in has expired. Please sign in again.");
      const response=await fetch(SUPABASE_URL+"/functions/v1/manage-property-photos",{
        method:"POST",
        headers:{
          "apikey":SUPABASE_PUBLISHABLE_KEY,
          "Authorization":"Bearer "+accessToken
        },
        body:formData
      });
      const responseText=await response.text();
      let result={};
      try { result=responseText ? JSON.parse(responseText) : {}; }
      catch { throw new Error("The photo service returned an unreadable response (HTTP "+response.status+")."); }
      if(!response.ok) throw new Error(result.error||("Photo upload failed (HTTP "+response.status+")."));
      input.value="";
      message("photoMessage",(result.uploaded||files.length)+" photograph(s) uploaded successfully.");
      await loadPropertyPhotos(currentPhotoPropertyId);
    } catch(error) {
      message("photoMessage",formatError(error),true);
    } finally {
      $("uploadPhotos").disabled=false;
    }
  }

  function renderEnquiries() {
    const query=$("enquirySearch").value.trim().toLowerCase();
    const statusFilter=$("enquiryStatusFilter").value;
    const sourceFilter=$("enquirySourceFilter").value;
    const filtered=enquiryRecords.filter(e=>{
      const text=[e.customer_name,e.phone,e.email,e.message].filter(Boolean).join(" ").toLowerCase();
      return (!query||text.includes(query))&&(statusFilter==="all"||e.status===statusFilter)&&(sourceFilter==="all"||(e.source||"website")===sourceFilter);
    });
    $("enquiryFilterSummary").textContent="Showing "+filtered.length+" of "+enquiryRecords.length+" enquiries.";
    const host=$("enquiriesList");host.replaceChildren();
    if(!filtered.length){host.textContent=enquiryRecords.length?"No enquiries match these filters.":"No customer enquiries yet.";return;}
    filtered.forEach(e=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=e.customer_name+" · "+e.phone;card.append(h);
      const source=document.createElement("p");source.className="small";source.textContent=(e.source==="whatsapp"?"WhatsApp":"Website")+" enquiry";card.append(source);
      const details=document.createElement("p");details.className="small";details.textContent=[e.email,e.status,new Date(e.created_at).toLocaleString()].filter(Boolean).join(" · ");card.append(details);
      if(e.property_title){const linked=document.createElement("p");linked.className="small";linked.textContent="Property: "+e.property_title;card.append(linked);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(e.phone||"").replace(/\D/g,"");
      const isLocalZambia=digits.startsWith("0");
      const waNumber=isLocalZambia?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call customer";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+e.customer_name+", thank you for contacting PRIME Estate & Cleaning Services. We are following up on your enquiry.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp customer";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
        else {const invalid=document.createElement("span");invalid.className="small";invalid.textContent="Check phone number before WhatsApp follow-up";actions.append(invalid);}}
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy enquiry details";
      copy.addEventListener("click",async()=>{
        const text=["PRIME customer enquiry","Name: "+(e.customer_name||""),"Phone: "+(e.phone||""),"Email: "+(e.email||"Not provided"),"Source: "+(e.source==="whatsapp"?"WhatsApp":"Website"),"Property: "+(e.property_title||"Not linked"),"Status: "+(e.status||"new"),"Received: "+new Date(e.created_at).toLocaleString(),"Message: "+(e.message||"")].join("\\n");
        try {
          if(navigator.clipboard&&window.isSecureContext) await navigator.clipboard.writeText(text);
          else {
            const temp=document.createElement("textarea");temp.value=text;temp.style.position="fixed";temp.style.opacity="0";document.body.append(temp);temp.select();
            const copied=document.execCommand("copy");temp.remove();if(!copied) throw new Error("Copy is not available in this browser.");
          }
          copy.textContent="Copied";
          setTimeout(()=>{copy.textContent="Copy enquiry details";},1800);
        } catch(error) { alert("Could not copy enquiry details. Please select and copy the message manually."); }
      });
      actions.append(copy);
      const quickStatus=(next,label)=>{
        const button=document.createElement("button");button.type="button";button.className="light";button.textContent=label;
        button.disabled=e.status===next;
        button.addEventListener("click",async()=>{
          button.disabled=true;
          const {error}=await db.from("enquiries").update({status:next}).eq("id",e.id);
          if(error){alert(formatError(error));button.disabled=false;return;}
          e.status=next;renderEnquiries();
        });
        actions.append(button);
      };
      quickStatus("contacted","Mark contacted");
      quickStatus("viewing","Mark viewing arranged");
      card.append(actions);
      const messageText=String(e.message||"");
      const typeMatch=messageText.match(/^Enquiry type:\s*([^\n]+)/i);
      if(typeMatch){const type=document.createElement("p");type.className="small";type.textContent="Enquiry type: "+typeMatch[1].trim();card.append(type);}
      const body=document.createElement("p");body.textContent=typeMatch?messageText.slice(typeMatch[0].length).replace(/^\s*\n?/,"").trim():messageText;card.append(body);
      const select=document.createElement("select");select.setAttribute("aria-label","Update enquiry status for "+e.customer_name);
      ["new","contacted","viewing","closed"].forEach(s=>{const o=document.createElement("option");o.value=s;o.textContent=s;o.selected=s===e.status;select.append(o);});
      select.addEventListener("change",async()=>{
        select.disabled=true;
        const {error}=await db.from("enquiries").update({status:select.value}).eq("id",e.id);
        if(error){alert(formatError(error));select.value=e.status;}
        else {e.status=select.value;renderEnquiries();}
        select.disabled=false;
      });card.append(select);host.append(card);
    });
  }

  async function loadEnquiries() {
    const {data,error}=await db.from("enquiries").select("id,customer_name,phone,email,message,status,source,created_at,property_id").order("created_at",{ascending:false}).limit(100);
    if(error) throw error;
    const {data:propertyData,error:propertyError}=await db.from("properties").select("id,title");
    if(propertyError) throw propertyError;
    const propertyTitles=new Map((propertyData||[]).map(p=>[p.id,p.title]));
    enquiryRecords=(data||[]).map(e=>({...e,property_title:e.property_id?propertyTitles.get(e.property_id)||"Linked property":null}));
    $("enquiryCount").textContent=enquiryRecords.length;
    populateViewingEnquiryOptions();
    populateDealOptions();
    const countStatus=(status)=>enquiryRecords.filter(e=>(e.status||"new")===status).length;
    $("newEnquiryCount").textContent=countStatus("new");
    $("contactedEnquiryCount").textContent=countStatus("contacted");
    $("viewingEnquiryCount").textContent=countStatus("viewing");
    $("closedEnquiryCount").textContent=countStatus("closed");
    renderEnquiries();
    renderDailyActivity();
    renderBusinessOverview();
  }
  function populateViewingEnquiryOptions() {
    const select=$("viewingEnquiry");
    if(!select) return;
    const previous=select.value;
    select.replaceChildren(new Option("No linked enquiry / walk-in client",""));
    enquiryRecords.forEach(e=>{
      const property=e.property_title?" · "+e.property_title:"";
      select.add(new Option(e.customer_name+" · "+e.phone+property,e.id));
    });
    if(enquiryRecords.some(e=>e.id===previous)) select.value=previous;
  }

  function populateViewingPropertyOptions() {
    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingEnquiry").value=v.enquiry_id||"";
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const linkedRows=viewingRecords.filter(v=>v.enquiry_id);
    const linkedEnquiryIds=[...new Set(linkedRows.map(v=>v.enquiry_id))];
    const successfulLinkedIds=[...new Set(linkedRows.filter(v=>v.outcome==="successful").map(v=>v.enquiry_id))];
    const linkedSuccessRate=linkedEnquiryIds.length?Math.round(successfulLinkedIds.length/linkedEnquiryIds.length*100)+"%":"—";
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps],["Enquiries linked to viewings",linkedEnquiryIds.length],["Linked enquiries with successful deal",successfulLinkedIds.length],["Success rate of linked enquiries",linkedSuccessRate]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const propertyLinkedIds=[...new Set(rows.filter(v=>v.enquiry_id).map(v=>v.enquiry_id))];
      const propertySuccessfulIds=[...new Set(rows.filter(v=>v.enquiry_id&&v.outcome==="successful").map(v=>v.enquiry_id))];
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Linked enquiries: "+propertyLinkedIds.length+" · Successful linked enquiries: "+propertySuccessfulIds.length+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,enquiry_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    populateViewingEnquiryOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  function populateDealOptions() {
    const properties=$("dealProperty"), enquiries=$("dealEnquiry");
    if(!properties||!enquiries) return;
    const previousProperty=properties.value, previousEnquiry=enquiries.value;
    properties.replaceChildren(new Option("Choose a property",""));
    propertyRecords.forEach(p=>properties.add(new Option(p.title+" · "+p.location,p.id)));
    enquiries.replaceChildren(new Option("No linked enquiry",""));
    enquiryRecords.forEach(e=>enquiries.add(new Option(e.customer_name+" · "+e.phone,e.id)));
    if(propertyRecords.some(p=>p.id===previousProperty)) properties.value=previousProperty;
    if(enquiryRecords.some(e=>e.id===previousEnquiry)) enquiries.value=previousEnquiry;
  }

  function dealMoney(amount,currency) {
    return new Intl.NumberFormat("en-ZM",{style:"currency",currency:currency==="USD"?"USD":"ZMW",maximumFractionDigits:2}).format(Number(amount)||0);
  }

  async function loadDeals() {
    const {data,error}=await db.from("property_deals").select("id,property_id,enquiry_id,transaction_type,customer_name,phone,deal_amount,currency,commission_received,completed_on,notes,created_at").order("completed_on",{ascending:false});
    if(error) throw error;
    dealRecords=data||[];
    populateDealOptions();
    renderDeals();
    renderBusinessOverview();
  }

  function renderDeals() {
    const totals=$("dealTotals"),host=$("dealsList");
    if(!totals||!host) return;
    totals.replaceChildren();host.replaceChildren();
    const groups={};
    dealRecords.forEach(d=>{
      const c=d.currency||"ZMW";
      if(!groups[c]) groups[c]={sales:0,rents:0,commission:0};
      const g=groups[c];
      if(d.transaction_type==="sale") g.sales+=Number(d.deal_amount)||0;
      else g.rents+=Number(d.deal_amount)||0;
      if(d.commission_received!==null&&d.commission_received!==undefined) g.commission+=Number(d.commission_received)||0;
    });
    const metrics=[["Completed deals",dealRecords.length]];
    Object.entries(groups).forEach(([currency,g])=>{
      metrics.push(["Recorded sales value ("+currency+")",dealMoney(g.sales,currency)]);
      metrics.push(["Recorded monthly rent value ("+currency+")",dealMoney(g.rents,currency)]);
      metrics.push(["Commission actually received ("+currency+")",dealMoney(g.commission,currency)]);
    });
    if(!dealRecords.length) metrics.push(["Recorded sales value","—"],["Recorded monthly rent value","—"],["Commission actually received","—"]);
    metrics.forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const val=document.createElement("div");val.className="stat";val.textContent=value;
      box.append(name,val);totals.append(box);
    });
    if(!dealRecords.length){host.textContent="No completed deals recorded yet. Only save a deal after the sale or rental agreement is completed.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    dealRecords.forEach(d=>{
      const card=document.createElement("article");card.className="item";
      const title=document.createElement("h3");title.textContent=d.customer_name+" · "+(d.transaction_type==="sale"?"Completed sale":"Completed rental");
      const detail=document.createElement("p");detail.className="small";
      detail.textContent=(propertyNames.get(d.property_id)||"Property record")+" · "+new Date(d.completed_on+"T00:00:00").toLocaleDateString()+" · "+dealMoney(d.deal_amount,d.currency)+(d.transaction_type==="rent"?" monthly rent":" sale value");
      const commission=document.createElement("p");commission.className="small";
      commission.textContent=d.commission_received===null||d.commission_received===undefined?"PRIME commission received: Not recorded":"PRIME commission actually received: "+dealMoney(d.commission_received,d.currency);
      card.append(title,detail,commission);
      if(d.phone){const contact=document.createElement("p");contact.className="small";contact.textContent="Customer phone: "+d.phone;card.append(contact);}
      if(d.notes){const note=document.createElement("p");note.className="small";note.textContent=d.notes;card.append(note);}
      host.append(card);
    });
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings(),loadDeals()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingEnquiry").addEventListener("change",()=>{
    const enquiry=enquiryRecords.find(e=>e.id===$("viewingEnquiry").value);
    if(!enquiry) return;
    $("viewingClientName").value=enquiry.customer_name||"";
    $("viewingPhone").value=enquiry.phone||"";
    if(enquiry.property_id&&propertyRecords.some(p=>p.id===enquiry.property_id)) $("viewingProperty").value=enquiry.property_id;
  });

  $("dealEnquiry").addEventListener("change",()=>{
    const enquiry=enquiryRecords.find(e=>e.id===$("dealEnquiry").value);
    if(!enquiry) return;
    $("dealCustomer").value=enquiry.customer_name||"";
    $("dealPhone").value=enquiry.phone||"";
    if(enquiry.property_id&&propertyRecords.some(p=>p.id===enquiry.property_id)){
      $("dealProperty").value=enquiry.property_id;
      const property=propertyRecords.find(p=>p.id===enquiry.property_id);
      if(property.transaction==="sale"||property.transaction==="rent") $("dealType").value=property.transaction;
    }
  });
  $("dealProperty").addEventListener("change",()=>{
    const property=propertyRecords.find(p=>p.id===$("dealProperty").value);
    if(property&&(property.transaction==="sale"||property.transaction==="rent")) $("dealType").value=property.transaction;
  });
  $("dealForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget,button=form.querySelector('button[type="submit"]');
    button.disabled=true;message("dealMessage","Saving completed deal…");
    const payload={
      property_id:$("dealProperty").value,enquiry_id:$("dealEnquiry").value||null,
      transaction_type:$("dealType").value,customer_name:$("dealCustomer").value.trim(),
      phone:$("dealPhone").value.trim()||null,deal_amount:Number($("dealAmount").value),
      currency:$("dealCurrency").value,
      commission_received:$("dealCommission").value===""?null:Number($("dealCommission").value),
      completed_on:$("dealDate").value,notes:$("dealNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const {error}=await db.from("property_deals").insert(payload);
      if(error) throw error;
      form.reset();$("dealDate").value=localDateKey();
      message("dealMessage","Completed deal saved successfully.");
      await loadDeals();
    }catch(error){message("dealMessage",formatError(error),true);}
    finally{button.disabled=false;}
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","deals","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshDeals").addEventListener("click",()=>loadDeals().catch(e=>message("dealMessage",formatError(e),true)));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingEnquiry").addEventListener("change",()=>{
    const enquiry=enquiryRecords.find(e=>e.id===$("viewingEnquiry").value);
    if(!enquiry) return;
    $("viewingClientName").value=enquiry.customer_name||"";
    $("viewingPhone").value=enquiry.phone||"";
    if(enquiry.property_id&&propertyRecords.some(p=>p.id===enquiry.property_id)) $("viewingProperty").value=enquiry.property_id;
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","deals","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","deals","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingEnquiry").addEventListener("change",()=>{
    const enquiry=enquiryRecords.find(e=>e.id===$("viewingEnquiry").value);
    if(!enquiry) return;
    $("viewingClientName").value=enquiry.customer_name||"";
    $("viewingPhone").value=enquiry.phone||"";
    if(enquiry.property_id&&propertyRecords.some(p=>p.id===enquiry.property_id)) $("viewingProperty").value=enquiry.property_id;
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","deals","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      enquiry_id:$("viewingEnquiry").value||null,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingEnquiry").value="";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();

    const formSelect=$("viewingProperty"), filterSelect=$("viewingPropertyFilter");
    const previous=formSelect.value, filterPrevious=filterSelect.value;
    formSelect.replaceChildren(new Option("Choose a property",""));
    filterSelect.replaceChildren(new Option("All properties","all"));
    propertyRecords.forEach(p=>{
      const label=p.title+" · "+p.location;
      formSelect.add(new Option(label,p.id));
      filterSelect.add(new Option(label,p.id));
    });
    if(propertyRecords.some(p=>p.id===previous)) formSelect.value=previous;
    if(propertyRecords.some(p=>p.id===filterPrevious)) filterSelect.value=filterPrevious;
  }

  function renderViewings() {
    const propertyFilter=$("viewingPropertyFilter").value, interestFilter=$("viewingInterestFilter").value, followFilter=$("viewingFollowUpFilter").value;
    const today=localDateKey();
    const filtered=viewingRecords.filter(v=>{
      const followState=!v.follow_up_date?"none":v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)?"due":"upcoming";
      return (propertyFilter==="all"||v.property_id===propertyFilter)&&(interestFilter==="all"||v.interest_level===interestFilter)&&(followFilter==="all"||followState===followFilter);
    });
    $("viewingFilterSummary").textContent="Showing "+filtered.length+" of "+viewingRecords.length+" recorded viewings.";
    const host=$("viewingsList");host.replaceChildren();
    if(!filtered.length){host.textContent=viewingRecords.length?"No viewings match these filters.":"No property viewings recorded yet.";return;}
    const propertyNames=new Map(propertyRecords.map(p=>[p.id,p.title]));
    filtered.forEach(v=>{
      const card=document.createElement("article");card.className="item";
      const h=document.createElement("h3");h.textContent=v.client_name+" · "+v.phone;card.append(h);
      const property=document.createElement("p");property.className="small";property.textContent="Property: "+(propertyNames.get(v.property_id)||"Property record");card.append(property);
      const date=document.createElement("p");date.className="small";date.textContent="Viewed: "+new Date(v.viewing_at).toLocaleString()+" · Attended: "+v.attendees_count;card.append(date);
      const status=document.createElement("p");status.className="small";status.textContent="Interest: "+({interested:"Interested",considering:"Considering",not_interested:"Not interested"}[v.interest_level]||v.interest_level)+" · Outcome: "+({pending:"Pending",offer_made:"Offer made",negotiating:"Negotiating",successful:"Successfully sold/rented",lost:"Not proceeding"}[v.outcome]||v.outcome);card.append(status);
      if(v.feedback){const feedback=document.createElement("p");feedback.textContent="Feedback: "+v.feedback;card.append(feedback);}
      if(v.follow_up_date){const follow=document.createElement("p");follow.className="small";const dueState=v.follow_up_date<today&&!["successful","lost"].includes(v.outcome)?"OVERDUE":v.follow_up_date===today&&!["successful","lost"].includes(v.outcome)?"DUE TODAY":"Scheduled";follow.textContent="Follow-up: "+new Date(v.follow_up_date+"T00:00:00").toLocaleDateString()+" · "+dueState;card.append(follow);}
      if(v.notes){const notes=document.createElement("p");notes.textContent="Notes: "+v.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="actions";
      const digits=String(v.phone||"").replace(/\D/g,"");
      if(digits){const call=document.createElement("a");call.href="tel:"+digits;call.textContent="Call client";call.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(call);
        const waNumber=digits.startsWith("0")?(digits.length===10?"260"+digits.slice(1):""):(digits.length>=8&&digits.length<=15?digits:"");
        if(waNumber){const whatsapp=document.createElement("a");whatsapp.href="https://wa.me/"+waNumber+"?text="+encodeURIComponent("Hello "+v.client_name+", thank you for viewing "+(propertyNames.get(v.property_id)||"the property")+" with PRIME Estate & Cleaning Services. We are following up to hear your feedback and whether you would like to proceed.");whatsapp.target="_blank";whatsapp.rel="noopener";whatsapp.textContent="WhatsApp follow-up";whatsapp.style.cssText="display:inline-block;padding:8px 10px;background:#e8eef4;border-radius:7px;text-decoration:none;color:#102b46;font-weight:700";actions.append(whatsapp);}
      }
      const copy=document.createElement("button");copy.type="button";copy.className="light";copy.textContent="Copy viewing record";
      copy.addEventListener("click",async()=>{
        const text=["PRIME property viewing","Property: "+(propertyNames.get(v.property_id)||""),"Client: "+v.client_name,"Phone: "+v.phone,"Viewing: "+new Date(v.viewing_at).toLocaleString(),"Attendees: "+v.attendees_count,"Interest: "+v.interest_level,"Outcome: "+v.outcome,"Feedback: "+(v.feedback||""),"Follow-up: "+(v.follow_up_date||"Not set"),"Notes: "+(v.notes||"")].join("\n");
        try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const temp=document.createElement("textarea");temp.value=text;document.body.append(temp);temp.select();if(!document.execCommand("copy"))throw new Error();temp.remove();}copy.textContent="Copied";setTimeout(()=>copy.textContent="Copy viewing record",1800);}catch{alert("Could not copy the viewing record.");}
      });
      actions.append(copy);
      const edit=document.createElement("button");edit.type="button";edit.className="light";edit.textContent="Edit viewing record";
      edit.addEventListener("click",()=>{
        const form=$("viewingForm");
        form.dataset.editId=v.id;
        $("viewingProperty").value=v.property_id;
        $("viewingClientName").value=v.client_name||"";
        $("viewingPhone").value=v.phone||"";
        const viewed=new Date(v.viewing_at);
        $("viewingDate").value=new Date(viewed.getTime()-viewed.getTimezoneOffset()*60000).toISOString().slice(0,16);
        $("viewingAttendees").value=v.attendees_count||1;
        $("viewingInterest").value=v.interest_level||"considering";
        $("viewingOutcome").value=v.outcome||"pending";
        $("viewingFollowUp").value=v.follow_up_date||"";
        $("viewingFeedback").value=v.feedback||"";
        $("viewingNotes").value=v.notes||"";
        form.querySelector('button[type="submit"]').textContent="Update viewing record";
        show("cancelViewingEdit");
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      actions.append(edit);card.append(actions);host.append(card);
    });
  }

  function renderViewingReport() {
    const today=localDateKey();
    const total=viewingRecords.length;
    const interested=viewingRecords.filter(v=>v.interest_level==="interested").length;
    const offers=viewingRecords.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
    const successful=viewingRecords.filter(v=>v.outcome==="successful").length;
    const followUps=viewingRecords.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
    const totals=$("viewingReportTotals");
    if(!totals||!$("viewingReportList")) return;
    totals.replaceChildren();
    [["Total viewings",total],["Interested clients",interested],["Offers / negotiations",offers],["Successful deals",successful],["Follow-ups due",followUps]].forEach(([label,value])=>{
      const box=document.createElement("div");box.className="item";
      const name=document.createElement("div");name.className="small";name.textContent=label;
      const count=document.createElement("div");count.className="stat";count.textContent=value;
      box.append(name,count);totals.append(box);
    });
    const host=$("viewingReportList");host.replaceChildren();
    if(!propertyRecords.length){host.textContent="Add a property to start tracking its viewing performance.";return;}
    propertyRecords.forEach(p=>{
      const rows=viewingRecords.filter(v=>v.property_id===p.id);
      const count=rows.length;
      const interestedCount=rows.filter(v=>v.interest_level==="interested").length;
      const offerCount=rows.filter(v=>["offer_made","negotiating"].includes(v.outcome)).length;
      const successCount=rows.filter(v=>v.outcome==="successful").length;
      const dueCount=rows.filter(v=>v.follow_up_date&&v.follow_up_date<=today&&!["successful","lost"].includes(v.outcome)).length;
      const card=document.createElement("article");card.className="item";
      const heading=document.createElement("h3");heading.textContent=p.title;card.append(heading);
      const location=document.createElement("p");location.className="small";location.textContent=[p.location,p.transaction==="rent"?"For rent":"For sale"].filter(Boolean).join(" · ");card.append(location);
      const metrics=document.createElement("p");metrics.className="small";
      metrics.textContent="Viewings: "+count+" · Interested: "+interestedCount+" · Offers / negotiations: "+offerCount+" · Successful: "+successCount+" · Follow-ups due: "+dueCount;
      card.append(metrics);
      const button=document.createElement("button");button.type="button";button.className="light";button.textContent="View client records";
      button.addEventListener("click",()=>{$("viewingPropertyFilter").value=p.id;$("viewingInterestFilter").value="all";$("viewingFollowUpFilter").value="all";renderViewings();$("viewingsList").scrollIntoView({behavior:"smooth",block:"start"});});
      card.append(button);host.append(card);
    });
  }

  async function loadViewings() {
    const {data,error}=await db.from("property_viewings").select("id,property_id,client_name,phone,viewing_at,attendees_count,interest_level,feedback,follow_up_date,outcome,notes,created_at").order("viewing_at",{ascending:false});
    if(error) throw error;
    viewingRecords=data||[];
    $("viewingCount").textContent=viewingRecords.length;
    populateViewingPropertyOptions();
    renderViewings();
    renderProperties();
    renderViewingReport();
    renderDailyActivity();
    renderBusinessOverview();
  }

  $("openPriorityEnquiries").addEventListener("click",()=>{
    activateTab("enquiries");
    $("enquiryStatusFilter").value="new";
    $("enquirySearch").value="";
    renderEnquiries();
    $("enquiriesView").scrollIntoView({behavior:"smooth",block:"start"});
  });

  $("refreshBusinessOverview").addEventListener("click",async()=>{
    const button=$("refreshBusinessOverview");button.disabled=true;button.textContent="Refreshing…";
    try { await Promise.all([loadProperties(),loadEnquiries(),loadViewings()]); }
    catch(error) { alert("Could not refresh the business overview: "+formatError(error)); }
    finally { button.disabled=false;button.textContent="Refresh overview"; }
  });

  $("viewingForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button[type="submit"]'),editId=form.dataset.editId;
    submit.disabled=true;message("viewingMessage",editId?"Updating viewing record…":"Saving viewing record…");
    const payload={
      property_id:$("viewingProperty").value,
      client_name:$("viewingClientName").value.trim(),
      phone:$("viewingPhone").value.trim(),
      viewing_at:new Date($("viewingDate").value).toISOString(),
      attendees_count:Number($("viewingAttendees").value),
      interest_level:$("viewingInterest").value,
      outcome:$("viewingOutcome").value,
      follow_up_date:$("viewingFollowUp").value||null,
      feedback:$("viewingFeedback").value.trim()||null,
      notes:$("viewingNotes").value.trim()||null,
      recorded_by:currentUser?.id||null
    };
    try{
      const result=editId
        ? await db.from("property_viewings").update(payload).eq("id",editId)
        : await db.from("property_viewings").insert(payload);
      if(result.error)throw result.error;
      form.reset();delete form.dataset.editId;$("viewingAttendees").value="1";$("viewingDate").value="";
      submit.textContent="Save viewing record";hide("cancelViewingEdit");
      message("viewingMessage",editId?"Viewing record updated successfully.":"Viewing record saved successfully.");
      await loadViewings();
    }catch(error){message("viewingMessage",formatError(error),true);}
    finally{submit.disabled=false;}
  });

  $("whatsappEnquiryForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    message("whatsappEnquiryMessage","Saving WhatsApp enquiry…");
    const payload={
      customer_name:$("waCustomerName").value.trim(),
      phone:$("waPhone").value.trim(),
      message:$("waMessage").value.trim(),
      source:"whatsapp",
      status:"new"
    };
    try {
      const {error}=await db.from("enquiries").insert(payload);
      if(error) throw error;
      form.reset();
      message("whatsappEnquiryMessage","WhatsApp enquiry saved successfully.");
      await loadEnquiries();
    } catch(error) {
      message("whatsappEnquiryMessage",formatError(error),true);
    } finally {
      submit.disabled=false;
    }
  });

  function activateTab(tab) {
    ["properties","enquiries","viewings","add"].forEach(t=>{ $(t+"View").classList.toggle("hidden",t!==tab); });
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
    const payload={title:$("title").value.trim(),transaction:$("transaction").value,property_type:$("propertyType").value,location:$("location").value.trim(),price_label:$("price").value.trim(),size_value:$("size").value?Number($("size").value):null,size_unit:$("sizeUnit").value,bedrooms:$("bedrooms").value===""?null:Number($("bedrooms").value),bathrooms:$("bathrooms").value===""?null:Number($("bathrooms").value),description:$("description").value.trim(),status:$("status").value};
    message("propertyMessage","Saving property…");
    const result=editId
      ? await db.from("properties").update(payload).eq("id",editId).select("id").single()
      : await db.from("properties").insert(payload).select("id").single();
    if(result.error){message("propertyMessage",formatError(result.error),true);return;}
    form.dataset.editId=result.data.id;
    currentPhotoPropertyId=result.data.id;
    show("photoPanel");
    message("propertyMessage","Property saved. You can now upload its photographs below.");
    activateTab("add");
    await Promise.all([loadProperties(),loadPropertyPhotos(currentPhotoPropertyId)]);
  });
  $("uploadPhotos").addEventListener("click",uploadPropertyPhotos);
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>activateTab(b.dataset.tab)));
  $("refreshProperties").addEventListener("click",()=>loadProperties().catch(e=>alert(formatError(e))));
  $("refreshEnquiries").addEventListener("click",()=>loadEnquiries().catch(e=>alert(formatError(e))));
  $("refreshViewings").addEventListener("click",()=>loadViewings().catch(e=>alert(formatError(e))));
  $("refreshActivity").addEventListener("click",async()=>{try{await Promise.all([loadEnquiries(),loadViewings()]);}catch(e){alert(formatError(e));}});
  $("cancelViewingEdit").addEventListener("click",()=>{
    const form=$("viewingForm");form.reset();delete form.dataset.editId;
    $("viewingAttendees").value="1";form.querySelector('button[type="submit"]').textContent="Save viewing record";
    hide("cancelViewingEdit");message("viewingMessage","Editing cancelled.");
  });
  ["viewingPropertyFilter","viewingInterestFilter","viewingFollowUpFilter"].forEach(id=>$(id).addEventListener("change",renderViewings));
  ["enquirySearch","enquiryStatusFilter","enquirySourceFilter"].forEach(id=>$(id).addEventListener(id==="enquirySearch"?"input":"change",renderEnquiries));
  $("propertySearch").addEventListener("input",renderProperties);
  ["propertyStatusFilter","propertyTransactionFilter"].forEach(id=>$(id).addEventListener("change",renderProperties));
  $("signOut").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;currentPhotoPropertyId=null;hide("appPanel");hide("mfaPanel");show("loginPanel");});
  db.auth.getSession().then(async({data,error})=>{if(error||!data.session)return;try{const ready=await ensureMfa();if(ready)await openDashboard();}catch(e){message("loginMessage",formatError(e),true);}});
})();
