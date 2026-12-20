(() => {
 const client=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_PUBLISHABLE_KEY);
 const $=id=>document.getElementById(id);
 let categories=[],nominees=[],categorySponsors=[];
 const say=(id,msg)=>$(id).textContent=msg;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function currentSession(){const {data:{session}}=await client.auth.getSession();if(session)await showDashboard(session);else{$('auth-view').classList.remove('admin-hidden');$('dashboard').classList.add('admin-hidden')}}
 $('auth-form').addEventListener('submit',async e=>{e.preventDefault();say('auth-message','A iniciar sessão...');const {error}=await client.auth.signInWithPassword({email:$('admin-email').value.trim(),password:$('admin-password').value});if(error){say('auth-message',error.message);return}await currentSession()});
 $('signup-btn').addEventListener('click',async()=>{say('auth-message','A criar conta...');const {data,error}=await client.auth.signUp({email:$('admin-email').value.trim(),password:$('admin-password').value});if(error){say('auth-message',error.message);return}say('auth-message','Conta criada. Confirma o email, se solicitado. Depois o administrador principal terá de te atribuir permissões.')});
 $('logout-btn').addEventListener('click',async()=>{await client.auth.signOut();await currentSession()});
 client.auth.onAuthStateChange((_event,session)=>{if(!session){$('dashboard').classList.add('admin-hidden');$('auth-view').classList.remove('admin-hidden')}});
 async function showDashboard(session){
  $('auth-view').classList.add('admin-hidden');$('dashboard').classList.remove('admin-hidden');$('admin-identity').textContent=session.user.email;
  const {data:profile,error}=await client.from('profiles').select('role').eq('id',session.user.id).maybeSingle();
  const role=profile?.role;
  if(error||!['super_admin','admin','vote_approver','content_admin'].includes(role)){$('dashboard').classList.add('admin-hidden');$('auth-view').classList.remove('admin-hidden');say('auth-message','Esta conta não tem permissões activas de administrador.');return}
  window.awardsAdminRole=role;
  const fullAccess=['super_admin','admin'].includes(role);
  $('team-panel').classList.toggle('admin-hidden',role!=='super_admin');
  $('elimination-panel')?.classList.toggle('admin-hidden',!fullAccess);
  $('private-results-panel')?.classList.toggle('admin-hidden',!fullAccess);
  privateResultRows=[]; renderPrivateResults();
  $('vote-correction-panel').classList.toggle('admin-hidden',!fullAccess);
  correctionReady=false;resetCorrectionResults();say('correction-status','');
  $('ceo-video-admin-panel').classList.toggle('admin-hidden',!['super_admin','admin','content_admin'].includes(role));
  ['add-category','save-nominee','delete-nominee','add-nominee'].forEach(id=>$(id).closest('.admin-panel').classList.toggle('admin-hidden',!fullAccess));
  $('submissions-body').closest('.admin-panel').classList.toggle('admin-hidden',!['super_admin','admin','vote_approver'].includes(role));
  say('dashboard-message','Sessão activa · '+({super_admin:'Super Admin',admin:'Admin',vote_approver:'Vote Approval',content_admin:'Content Admin'}[role]||role));
  if(role!=='vote_approver') await loadCategories();
  $('category-sponsors-panel').classList.toggle('admin-hidden',!['super_admin','admin','content_admin'].includes(role));
  if(['super_admin','admin','content_admin'].includes(role)) await loadCategorySponsors();
  if(role!=='vote_approver') await loadNominees();
  if(role!=='content_admin'){await loadSubmissions();await loadApprovalAudit();}
  if(fullAccess){await loadCorrectionHistory();await loadPrivateResults();}
 }
 async function loadAll(){await loadCategories();await loadNominees();await loadSubmissions()}
 async function loadCategories(){
  const {data,error}=await client.from('categories').select('id,title,display_order').order('display_order');
  if(error){say('dashboard-message',error.message);return}categories=data||[];
  ['edit-category','new-category'].forEach(id=>{$(id).innerHTML=categories.map(c=>'<option value="'+c.id+'">'+esc(c.title)+'</option>').join('')});
 }
 async function loadCategorySponsors(){
  const {data,error}=await client.from('category_sponsors').select('id,category_id,sponsor_name,logo_path,website_url,is_active').order('sponsor_name');
  if(error){say('sponsor-admin-status','Não foi possível carregar patrocinadores: '+error.message);return}
  categorySponsors=data||[];
  $('sponsor-category').innerHTML=categories.map(c=>'<option value="'+c.id+'">'+esc(c.title)+'</option>').join('');
  $('category-sponsors-body').innerHTML=categorySponsors.map(s=>{const c=categories.find(x=>x.id===s.category_id);return '<tr><td>'+esc(c?.title||'Categoria removida')+'</td><td>'+esc(s.sponsor_name)+'</td><td>'+(s.logo_path?'Logótipo carregado':'—')+'</td></tr>'}).join('')||'<tr><td colspan="3">Ainda não existem patrocinadores.</td></tr>';
  loadSelectedSponsor();
 }
 function loadSelectedSponsor(){
  const item=categorySponsors.find(s=>s.category_id===$('sponsor-category').value);
  $('sponsor-name').value=item?.sponsor_name||'';$('sponsor-website').value=item?.website_url||'';$('sponsor-logo').value='';
 }
 $('sponsor-category')?.addEventListener('change',loadSelectedSponsor);
 $('save-category-sponsor')?.addEventListener('click',async()=>{
  const category_id=$('sponsor-category').value,sponsor_name=$('sponsor-name').value.trim(),websiteRaw=$('sponsor-website').value.trim(),file=$('sponsor-logo').files[0];
  if(!category_id||!sponsor_name)return say('sponsor-admin-status','Escolhe uma categoria e indica o nome do patrocinador.');
  let website_url=null;if(websiteRaw){try{const parsed=new URL(websiteRaw);if(!['http:','https:'].includes(parsed.protocol))throw new Error();website_url=parsed.href}catch{return say('sponsor-admin-status','Indica um website válido começado por https://')}}
  say('sponsor-admin-status','A guardar patrocinador...');
  const existing=categorySponsors.find(s=>s.category_id===category_id);let logo_path=existing?.logo_path||null;
  if(file){
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)return say('sponsor-admin-status','Usa PNG, JPG ou WEBP até 5 MB.');
   const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg',path=category_id+'/'+Date.now()+'.'+ext;
   const {error:uploadError}=await client.storage.from('category-sponsor-logos').upload(path,file,{upsert:true,contentType:file.type});
   if(uploadError)return say('sponsor-admin-status','Erro no logótipo: '+uploadError.message);
   logo_path=path;
  }
  const payload={category_id,sponsor_name,website_url,logo_path,is_active:true,updated_at:new Date().toISOString()};
  const {error}=await client.from('category_sponsors').upsert(payload,{onConflict:'category_id'});
  if(error)return say('sponsor-admin-status','Erro ao guardar: '+error.message);
  say('sponsor-admin-status','Patrocinador guardado e publicado.');await loadCategorySponsors();
 });
 $('remove-category-sponsor')?.addEventListener('click',async()=>{
  const category_id=$('sponsor-category').value;if(!category_id)return;
  const existing=categorySponsors.find(s=>s.category_id===category_id);if(!existing)return say('sponsor-admin-status','Esta categoria não tem patrocinador.');
  if(!confirm('Remover o patrocinador desta categoria?'))return;
  const {error}=await client.from('category_sponsors').delete().eq('category_id',category_id);
  if(error)return say('sponsor-admin-status','Não foi possível remover: '+error.message);
  say('sponsor-admin-status','Patrocínio removido.');await loadCategorySponsors();
 });
 async function loadNominees(){
  const {data,error}=await client.from('nominees').select('id,name,category_id,image_path,display_order,is_active').order('display_order');
  if(error){say('dashboard-message',error.message);return}nominees=data||[];populateNominees();populateCorrectionSources();
 }
 function populateNominees(){
  const cat=$('edit-category').value||categories[0]?.id;
  const list=nominees.filter(n=>n.category_id===cat);
  $('edit-nominee').innerHTML=list.map(n=>'<option value="'+n.id+'">'+esc(n.name)+(n.is_active?'':' — ELIMINADO')+'</option>').join('');
  showSelectedNominee();
 }
 function showSelectedNominee(){const n=nominees.find(x=>x.id===$('edit-nominee').value);$('nominee-name').value=n?.name||''}
 $('edit-category').addEventListener('change',populateNominees);$('edit-nominee').addEventListener('change',showSelectedNominee);
 async function loadApprovalAudit(){
  const root=$('approval-audit-body');if(!root)return;
  const {data,error}=await client.from('vote_approval_audit').select('id,approved_at,ip_address,city,region,country,submission:vote_submissions(quantity,amount,currency,payment_method,nominee:nominees(name),category:categories(title))').order('approved_at',{ascending:false}).limit(50);
  if(error){root.innerHTML='<tr><td colspan="7">Não foi possível carregar o registo: '+esc(error.message)+'</td></tr>';return}
  root.innerHTML=(data||[]).map(row=>'<tr><td>'+new Date(row.approved_at).toLocaleString('pt-PT')+'</td><td>'+esc(row.submission?.nominee?.name)+'<br><small>'+esc(row.submission?.category?.title)+'</small></td><td>'+Number(row.submission?.quantity||0)+'</td><td>'+esc(row.ip_address||'—')+'</td><td>'+esc([row.city,row.region,row.country].filter(Boolean).join(', ')||'Localização indisponível')+'</td><td>'+esc(row.submission?.payment_method||'—')+'</td><td>'+esc(row.submission?.amount??'—')+' '+esc(row.submission?.currency||'')+'</td></tr>').join('')||'<tr><td colspan="7">Ainda não existem aprovações registadas.</td></tr>';
 }
 $('refresh-approval-audit')?.addEventListener('click',loadApprovalAudit);
 async function loadSubmissions(){
  const {data,error}=await client.from('vote_submissions').select('id,created_at,quantity,payment_method,amount,currency,payment_reference,transaction_reference,voter_email,payer_name,proof_path,status,nominees(name),categories(title)').eq('status','pending').order('created_at',{ascending:true});
  if(error){say('dashboard-message',error.message);return}
  $('submissions-body').innerHTML=(data||[]).map(v=>'<tr><td>'+new Date(v.created_at).toLocaleString('pt-PT')+'</td><td>'+esc(v.nominees?.name)+'<br><small>'+esc(v.categories?.title)+'</small></td><td>'+v.quantity+'</td><td>'+esc(v.payment_method)+'<br>'+esc(v.amount)+' '+esc(v.currency)+'</td><td>'+esc(v.payer_name||v.voter_email)+'<br><small>'+esc(v.transaction_reference)+'</small></td><td>'+esc(v.payment_reference)+'</td><td>'+(v.proof_path?'<button class="admin-btn secondary" data-proof="'+esc(v.proof_path)+'">VER</button>':'—')+'</td><td><button class="admin-btn" data-approve="'+v.id+'">APROVAR</button><button class="admin-btn danger" data-reject="'+v.id+'">REJEITAR</button></td></tr>').join('')||'<tr><td colspan="8">Não existem submissões pendentes.</td></tr>';
 }
 $('upload-ceo-video')?.addEventListener('click',async()=>{
  const file=$('ceo-video-file').files[0],button=$('upload-ceo-video');
  if(!file){say('ceo-video-status','Escolhe primeiro um ficheiro MP4.');return}
  if(file.type!=='video/mp4'&&!file.name.toLowerCase().endsWith('.mp4')){say('ceo-video-status','Formato inválido. Escolhe um vídeo MP4.');return}
  if(file.size>500*1024*1024){say('ceo-video-status','O vídeo excede o limite de 500 MB.');return}
  button.disabled=true;button.textContent='A CARREGAR...';say('ceo-video-status','A carregar o vídeo. Mantém esta página aberta até terminar...');
  try{
   const {error}=await client.storage.from('ceo-message').upload('current.mp4',file,{upsert:true,contentType:'video/mp4',cacheControl:'60'});
   if(error)throw error;
   say('ceo-video-status','Vídeo carregado com sucesso. Já está disponível na página principal.');
   $('ceo-video-file').value='';
  }catch(error){say('ceo-video-status','Não foi possível carregar: '+error.message)}
  finally{button.disabled=false;button.textContent='CARREGAR VÍDEO DO CEO'}
 });
 $('eliminate-under-20')?.addEventListener('click',async()=>{
  if(!['super_admin','admin'].includes(window.awardsAdminRole))return say('elimination-status','Sem permissões para esta operação.');
  const button=$('eliminate-under-20');button.disabled=true;say('elimination-status','A calcular votos aprovados...');
  try{
   const [peopleResult,votesResult]=await Promise.all([
    client.from('nominees').select('id,name,category_id,is_active').eq('is_active',true),
    getAdminVoteTotals()
   ]);
   if(peopleResult.error)throw peopleResult.error;
   if(votesResult.error)throw votesResult.error;
   const totals=new Map((votesResult.data||[]).map(row=>[row.nominee_id,Number(row.vote_count)||0]));
   const eliminated=(peopleResult.data||[]).filter(person=>(totals.get(person.id)||0)<20);
   if(!eliminated.length){say('elimination-status','Nenhum candidato activo tem menos de 20 votos aprovados. Não foi alterado nenhum registo.');return}
   const preview=eliminated.slice(0,12).map(person=>person.name+' ('+(totals.get(person.id)||0)+')').join(', ')+(eliminated.length>12?' e mais '+(eliminated.length-12):'');
   if(!confirm('Serão retirados da votação '+eliminated.length+' candidatos com menos de 20 votos aprovados. Os registos e os votos serão preservados.\n\n'+preview+'\n\nConfirmas?')){say('elimination-status','Operação cancelada.');return}
   const ids=eliminated.map(person=>person.id);let changed=0;
   for(let i=0;i<ids.length;i+=100){
    const batch=ids.slice(i,i+100);
    const {data,error}=await client.from('nominees').update({is_active:false}).in('id',batch).eq('is_active',true).select('id');
    if(error)throw error;changed+=(data||[]).length;
   }
   await loadNominees();await loadPrivateResults();
   say('elimination-status',changed+' candidato(s) retirado(s) da votação por terem menos de 20 votos aprovados. Os registos e os votos foram preservados; os candidatos continuam identificados como ELIMINADO nesta área de administração.');
  }catch(error){console.error('Bulk nominee elimination:',error);say('elimination-status','Erro ao eliminar candidatos: '+(error.message||'erro desconhecido'))}
  finally{button.disabled=false}
 });
 $('refresh-submissions')?.addEventListener('click',loadSubmissions);
 $('submissions-body').addEventListener('click',async e=>{
  const proof=e.target.dataset.proof;if(proof){const {data,error}=await client.storage.from('payment-proofs').createSignedUrl(proof,90);if(error){say('dashboard-message',error.message);return}window.open(data.signedUrl,'_blank','noopener');return}
  const approve=e.target.dataset.approve,reject=e.target.dataset.reject,id=approve||reject;if(!id)return;
  const next=approve?'approved':'rejected';if(!confirm('Confirmas '+(approve?'a aprovação':'a rejeição')+' desta submissão?'))return;
  const {error}=await client.rpc('admin_review_vote_submission',{submission_id:id,decision:next});
  if(error){say('dashboard-message',error.message);return}
  if(approve){
   const {data:{session}}=await client.auth.getSession();
   try{
    const audit=await fetch('/api/log-vote-approval',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({submission_id:id})});
    const payload=await audit.json();
    if(!audit.ok)throw new Error(payload.error||'Não foi possível registar o IP.');
   }catch(auditError){console.error('Approval IP audit:',auditError);say('dashboard-message','Voto aprovado, mas não foi possível registar IP/localização: '+auditError.message);await loadSubmissions();await loadApprovalAudit();return}
  }
  say('dashboard-message','Submissão '+(approve?'aprovada e IP registado.':'rejeitada.'));await loadSubmissions();if(approve){await loadApprovalAudit();if(privateResultsAllowed())await loadPrivateResults();}
 });
 $('save-nominee').addEventListener('click',async()=>{
  const id=$('edit-nominee').value,n=nominees.find(x=>x.id===id);if(!n)return;
  const updates={name:$('nominee-name').value.trim()};if(!updates.name){say('dashboard-message','Indica um nome válido.');return}
  const file=$('nominee-photo').files[0];
  if(file){if(file.size>5*1024*1024){say('dashboard-message','A imagem excede 5 MB.');return}const ext=file.name.split('.').pop().toLowerCase(),path=id+'/'+Date.now()+'.'+ext;const {error:upErr}=await client.storage.from('nominee-images').upload(path,file,{upsert:true,contentType:file.type});if(upErr){say('dashboard-message',upErr.message);return}updates.image_path=path}
  const {error}=await client.from('nominees').update(updates).eq('id',id);if(error){say('dashboard-message',error.message);return}say('dashboard-message','Nomeado actualizado.');$('nominee-photo').value='';await loadNominees();
 });
 $('delete-nominee').addEventListener('click',async()=>{const id=$('edit-nominee').value;if(!id||!confirm('Remover este nomeado da votação?'))return;say('dashboard-message','A remover nomeado...');const {data,error}=await client.from('nominees').update({is_active:false}).eq('id',id).select('id').maybeSingle();if(error){say('dashboard-message','Não foi possível remover: '+error.message);return}if(!data){say('dashboard-message','Nenhum registo foi actualizado. Verifica as permissões desta conta no Supabase.');return}nominees=nominees.filter(n=>n.id!==id);populateNominees();say('dashboard-message','Nomeado removido da votação. Já não aparece na lista nem no ranking público.');});
 $('add-category').addEventListener('click',async()=>{
  const title=$('new-category-title').value.trim();
  const names=[...new Set($('new-category-nominees').value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean))];
  if(!title)return say('dashboard-message','Indica o nome da categoria.');
  if(!names.length)return say('dashboard-message','Adiciona pelo menos um nomeado, um por linha.');
  say('dashboard-message','A criar categoria e nomeados...');
  let category=categories.find(c=>c.title.toLocaleLowerCase()===title.toLocaleLowerCase());
  if(!category){
   const {data,error}=await client.from('categories').insert({title,display_order:categories.length+1,is_active:true}).select('id,title,display_order').single();
   if(error){say('dashboard-message',error.message);return}
   category=data;
  }
  const existing=nominees.filter(n=>n.category_id===category.id).map(n=>n.name.toLocaleLowerCase());
  const fresh=names.filter(n=>!existing.includes(n.toLocaleLowerCase()));
  if(fresh.length){
   const rows=fresh.map((name,i)=>({category_id:category.id,name,display_order:existing.length+i+1,is_active:true}));
   const {error}=await client.from('nominees').insert(rows);
   if(error){say('dashboard-message','Categoria criada, mas houve um erro ao adicionar os nomeados: '+error.message);await loadAll();return}
  }
  $('new-category-title').value='';$('new-category-nominees').value='';
  say('dashboard-message','Categoria "'+title+'" guardada. '+fresh.length+' novo(s) nomeado(s) adicionado(s).');
  await loadAll();
 });
 $('save-team-role')?.addEventListener('click',async()=>{
  const email=$('team-email').value.trim(),role=$('team-role').value;
  if(!email)return say('team-message','Indica o email da conta.');
  say('team-message','A actualizar permissões...');
  const {error}=await client.rpc('admin_manage_awards_user',{target_email:email,new_role:role});
  if(error){say('team-message',error.message);return}
  say('team-message','Permissão actualizada para '+email+'. A pessoa deve terminar sessão e voltar a entrar.');
  $('team-email').value='';
 });
 $('add-nominee').addEventListener('click',async()=>{const category_id=$('new-category').value,name=$('new-name').value.trim();if(!name)return say('dashboard-message','Escreve o nome do nomeado.');const {error}=await client.from('nominees').insert({category_id,name,display_order:nominees.filter(n=>n.category_id===category_id).length+1});if(error){say('dashboard-message',error.message);return}$('new-name').value='';say('dashboard-message','Nomeado adicionado.');await loadNominees()});

 // Approved vote correction: keep the original paid submission and record the move.
 $('submissions-body').closest('.admin-panel').insertAdjacentHTML('afterend',"\n<section id=\"vote-correction-panel\" class=\"admin-panel admin-hidden\">\n <h2>Corrigir votos aprovados</h2>\n <p class=\"admin-note\">Transfere uma submissão aprovada para o nomeado e a categoria correctos. A quantidade, o pagamento e o comprovativo são preservados. Só administradores podem efectuar correcções.</p>\n <form id=\"correction-search\" class=\"admin-form\">\n  <label class=\"admin-note\">Nomeado e categoria de origem<select id=\"correction-source\" required></select></label>\n  <label class=\"admin-note\">Quantidade de votos (opcional)<input type=\"number\" id=\"correction-quantity\" min=\"1\" step=\"1\" placeholder=\"Ex.: 10\"></label>\n  <button type=\"submit\" id=\"correction-search-btn\" class=\"admin-btn secondary\">PROCURAR VOTOS APROVADOS</button>\n </form>\n <p id=\"correction-status\" class=\"admin-status\" role=\"status\"></p>\n <div class=\"admin-table-wrap\"><table class=\"admin-table\"><thead><tr><th>DATA DA SUBMISSÃO</th><th>VOTOS</th><th>PAGAMENTO</th><th>EMAIL / REFERÊNCIA</th><th>COMPROVATIVO</th><th>ACÇÃO</th></tr></thead><tbody id=\"correction-results\"><tr><td colspan=\"6\">Escolhe o nomeado de origem e procura.</td></tr></tbody></table></div>\n <div class=\"admin-actions\" style=\"margin-top:12px\">\n  <button type=\"button\" id=\"correction-prev\" class=\"admin-btn secondary\" disabled>ANTERIOR</button>\n  <button type=\"button\" id=\"correction-next\" class=\"admin-btn secondary\" disabled>SEGUINTE</button>\n </div>\n <form id=\"correction-transfer-form\" class=\"admin-form admin-hidden\" style=\"margin-top:20px\">\n  <p id=\"correction-selected\" class=\"admin-status\" style=\"grid-column:1/-1\"></p>\n  <label class=\"admin-note\">Nomeado e categoria de destino<select id=\"correction-target\" required></select></label>\n  <label class=\"admin-note\">Motivo da correcção<input id=\"correction-reason\" type=\"text\" maxlength=\"500\" placeholder=\"Ex.: Categoria incorrecta na submissão\" required></label>\n  <button type=\"submit\" id=\"correction-transfer-btn\" class=\"admin-btn\">TRANSFERIR VOTOS</button>\n </form>\n <h3 style=\"margin-top:28px\">Histórico de correcções</h3>\n <p id=\"correction-history-status\" class=\"admin-status\" role=\"status\"></p>\n <div class=\"admin-actions\"><button type=\"button\" id=\"correction-history-refresh\" class=\"admin-btn secondary\">ACTUALIZAR HISTÓRICO</button></div>\n <div class=\"admin-table-wrap\"><table class=\"admin-table\"><thead><tr><th>DATA</th><th>ORIGEM</th><th>DESTINO</th><th>VOTOS</th><th>MOTIVO / SUBMISSÃO</th><th>ADMIN</th></tr></thead><tbody id=\"correction-history\"></tbody></table></div>\n</section>");
 let correctionRows=[],correctionSelection=null,correctionPage=0,correctionToken=0,correctionHasNext=false,correctionReady=false,correctionBusy=false,correctionSearching=false;
 const correctionAllowed=()=>['super_admin','admin'].includes(window.awardsAdminRole);
 const nomineeLabel=n=>n.name+' — '+(categories.find(c=>c.id===n.category_id)?.title||'Categoria indisponível');
 const sortedNominees=()=>[...nominees].sort((a,b)=>nomineeLabel(a).localeCompare(nomineeLabel(b),'pt'));
 function resetCorrectionSelection(){
  correctionSelection=null;$('correction-transfer-form').classList.add('admin-hidden');
  $('correction-reason').value='';$('correction-selected').textContent='';
 }
 function resetCorrectionResults(){
  correctionToken++;correctionRows=[];correctionPage=0;correctionHasNext=false;correctionSearching=false;resetCorrectionSelection();
  $('correction-results').innerHTML='<tr><td colspan="6">Escolhe o nomeado de origem e procura.</td></tr>';
  updateCorrectionControls();
 }
 function updateCorrectionControls(){
  $('correction-search-btn').disabled=correctionBusy||correctionSearching;
  $('correction-source').disabled=correctionBusy;$('correction-quantity').disabled=correctionBusy;
  $('correction-prev').disabled=correctionBusy||correctionSearching||correctionPage===0;
  $('correction-next').disabled=correctionBusy||correctionSearching||!correctionHasNext;
  $('correction-target').disabled=correctionBusy;$('correction-reason').disabled=correctionBusy;
  $('correction-transfer-btn').disabled=correctionBusy||correctionSearching||!correctionReady||!correctionSelection;
 }
 function populateCorrectionSources(){
  const chosen=$('correction-source').value;
  $('correction-source').innerHTML='<option value="">Escolhe um nomeado</option>'+sortedNominees().map(n=>'<option value="'+esc(n.id)+'">'+esc(nomineeLabel(n)+(n.is_active?'':' (ELIMINADO)'))+'</option>').join('');
  if(nominees.some(n=>n.id===chosen))$('correction-source').value=chosen;
 }
 async function loadCorrectionHistory(){
  if(!correctionAllowed())return;
  const {data,error}=await client.from('vote_correction_audit').select('id,corrected_at,corrected_by,submission_id,quantity,old_nominee_name,old_category_title,new_nominee_name,new_category_title,reason').order('corrected_at',{ascending:false}).order('id',{ascending:false}).limit(50);
  correctionReady=!error;updateCorrectionControls();
  if(error){
   say('correction-history-status',(error.code==='PGRST205'||error.code==='42P01')?'A correcção de votos precisa de ser activada no Supabase (vote-correction-migration.sql).':'Não foi possível carregar o histórico: '+error.message);
   $('correction-history').innerHTML='';return;
  }
  say('correction-history-status','');
  $('correction-history').innerHTML=(data||[]).map(r=>'<tr><td>'+esc(new Date(r.corrected_at).toLocaleString('pt-PT'))+'</td><td>'+esc(r.old_nominee_name)+'<br><small>'+esc(r.old_category_title)+'</small></td><td>'+esc(r.new_nominee_name)+'<br><small>'+esc(r.new_category_title)+'</small></td><td>'+esc(r.quantity)+'</td><td>'+esc(r.reason)+'<br><small>'+esc(r.submission_id)+'</small></td><td><small>'+esc(r.corrected_by)+'</small></td></tr>').join('')||'<tr><td colspan="6">Ainda não existem correcções.</td></tr>';
 }
 async function searchCorrections(page=0){
  if(!correctionAllowed()||correctionBusy)return;
  const source=$('correction-source').value,qty=$('correction-quantity').value;
  const sourceNominee=nominees.find(n=>n.id===source);
  if(!sourceNominee)return say('correction-status','Escolhe o nomeado de origem.');
  if(qty&&(!Number.isSafeInteger(Number(qty))||Number(qty)<1))return say('correction-status','Indica uma quantidade válida.');
  let token=++correctionToken;resetCorrectionSelection();correctionRows=[];correctionSearching=true;correctionHasNext=false;updateCorrectionControls();
  say('correction-status','A procurar submissões aprovadas...');
  $('correction-results').innerHTML='';
  try{
   let query=client.from('vote_submissions').select('id,created_at,quantity,nominee_id,category_id,payment_method,amount,currency,payment_reference,transaction_reference,voter_email,payer_name,proof_path').eq('status','approved').eq('nominee_id',source).eq('category_id',sourceNominee.category_id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(page*50,page*50+50);
   if(qty)query=query.eq('quantity',Number(qty));
   const {data,error}=await query;
   if(token!==correctionToken)return;
   if(error)throw error;
   correctionPage=page;correctionHasNext=(data||[]).length>50;correctionRows=(data||[]).slice(0,50);
   $('correction-results').innerHTML=correctionRows.map(v=>'<tr><td>'+esc(new Date(v.created_at).toLocaleString('pt-PT'))+'</td><td>'+esc(v.quantity)+'</td><td>'+esc(v.payment_method)+'<br>'+esc(v.amount)+' '+esc(v.currency)+'</td><td>'+esc(v.payer_name||'')+'<br><small>'+esc(v.voter_email||'')+'</small><br><small>'+esc(v.transaction_reference||v.payment_reference||'Sem referência')+'</small><br><small>ID: '+esc(v.id)+'</small></td><td>'+(v.proof_path?'<button type="button" class="admin-btn secondary" data-correction-proof="'+esc(v.id)+'">VER</button>':'—')+'</td><td><button type="button" class="admin-btn" data-correction-select="'+esc(v.id)+'">CORRIGIR</button></td></tr>').join('')||'<tr><td colspan="6">Não foram encontradas submissões aprovadas.</td></tr>';
   say('correction-status',correctionRows.length+' submissão(ões) nesta página. Confirma a referência e quantidade antes de escolher.');
  }catch(error){if(token===correctionToken){say('correction-status','Não foi possível procurar: '+(error.message||'erro desconhecido'));$('correction-results').innerHTML='<tr><td colspan="6">Erro ao carregar.</td></tr>'}}
  finally{if(token===correctionToken){correctionSearching=false;updateCorrectionControls()}}
 }
 $('correction-source').addEventListener('change',()=>{resetCorrectionResults();say('correction-status','')});
 $('correction-quantity').addEventListener('input',()=>{resetCorrectionResults();say('correction-status','')});
 $('correction-search').addEventListener('submit',e=>{e.preventDefault();searchCorrections(0)});
 $('correction-prev').addEventListener('click',()=>searchCorrections(Math.max(0,correctionPage-1)));
 $('correction-next').addEventListener('click',()=>{if(correctionHasNext)searchCorrections(correctionPage+1)});
 $('correction-history-refresh').addEventListener('click',loadCorrectionHistory);
 $('correction-results').addEventListener('click',async e=>{
  if(!correctionAllowed()||correctionBusy)return;
  const proofId=e.target.dataset.correctionProof,selectedId=e.target.dataset.correctionSelect;
  const row=correctionRows.find(v=>v.id===(proofId||selectedId));
  if(!row)return;
  if(proofId){
   const {data,error}=await client.storage.from('payment-proofs').createSignedUrl(row.proof_path,90);
   if(error)return say('correction-status','Erro no comprovativo: '+error.message);
   window.open(data.signedUrl,'_blank','noopener');return;
  }
  resetCorrectionSelection();correctionSelection=row;
  const old=nominees.find(n=>n.id===row.nominee_id);
  $('correction-selected').textContent=row.quantity+' voto(s) de '+(old?nomineeLabel(old):row.nominee_id)+' · Submissão '+row.id;
  $('correction-target').innerHTML='<option value="">Escolhe o destino correcto</option>'+sortedNominees().filter(n=>n.is_active&&n.id!==row.nominee_id).map(n=>'<option value="'+esc(n.id)+'">'+esc(nomineeLabel(n))+'</option>').join('');
  $('correction-transfer-form').classList.remove('admin-hidden');updateCorrectionControls();
  $('correction-target').focus();
 });
 $('correction-transfer-form').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!correctionAllowed()||correctionBusy||!correctionReady||!correctionSelection)return;
  const row=correctionSelection,old=nominees.find(n=>n.id===row.nominee_id),dest=nominees.find(n=>n.id===$('correction-target').value&&n.is_active),reason=$('correction-reason').value.trim();
  if(!dest||!old||dest.id===old.id||!reason)return say('correction-status','Escolhe o destino correcto e indica o motivo.');
  if(!confirm('Transferir '+row.quantity+' voto(s)?\n\nDE: '+nomineeLabel(old)+'\nPARA: '+nomineeLabel(dest)+'\n\nO pagamento e a quantidade total não serão alterados.'))return;
  correctionBusy=true;updateCorrectionControls();say('correction-status','A transferir a submissão...');
  try{
   const {data,error}=await client.rpc('admin_transfer_approved_votes',{p_submission_id:row.id,p_expected_nominee_id:row.nominee_id,p_expected_category_id:row.category_id,p_expected_quantity:row.quantity,p_new_nominee_id:dest.id,p_new_category_id:dest.category_id,p_reason:reason});
   if(error)throw error;
   const message=row.quantity+' voto(s) transferido(s) de '+nomineeLabel(old)+' para '+nomineeLabel(dest)+'. Correcção #' + data + '.';
   correctionBusy=false;resetCorrectionResults();await searchCorrections(0);say('correction-status',message);await loadCorrectionHistory();await loadApprovalAudit();await loadPrivateResults();
  }catch(error){say('correction-status','Não foi possível confirmar a correcção: '+(error.message||'erro desconhecido')+'. Actualiza a lista antes de tentar novamente.');resetCorrectionResults()}
  finally{correctionBusy=false;updateCorrectionControls()}
 });


 let privateResultRows=[];
 const privateResultsAllowed=()=>['super_admin','admin'].includes(window.awardsAdminRole);
 async function getAdminVoteTotals(){
  const result=await client.rpc('admin_get_private_vote_totals');
  // Keep administration operational until the Supabase security migration is installed.
  if(result.error&&['PGRST202','42883'].includes(result.error.code))return client.from('approved_vote_totals').select('nominee_id,vote_count');
  return result;
 }
 function renderPrivateResults(){
  const root=$('private-results-body');if(!root)return;
  if(!privateResultsAllowed()){root.innerHTML='';say('private-results-total','');return}
  const chosen=$('private-results-category').value;
  root.innerHTML=privateResultRows.filter(r=>!chosen||r.category_id===chosen).map(r=>'<tr><td>'+esc(r.category)+'</td><td>'+esc(r.name)+'</td><td>'+r.votes.toLocaleString('pt-PT')+'</td><td>'+(r.is_active?'ACTIVO':'ELIMINADO')+'</td></tr>').join('')||'<tr><td colspan="4">Sem resultados disponíveis.</td></tr>';
 }
 async function loadPrivateResults(){
  if(!privateResultsAllowed()||!$('private-results-panel'))return;
  const button=$('refresh-private-results');button.disabled=true;say('private-results-status','A carregar resultados...');
  try{
   const [totals,people,cats]=await Promise.all([getAdminVoteTotals(),client.from('nominees').select('id,name,category_id,is_active'),client.from('categories').select('id,title,display_order').order('display_order')]);
   if(totals.error||people.error||cats.error)throw totals.error||people.error||cats.error;
   if(!privateResultsAllowed())return;
   const map=new Map((totals.data||[]).map(v=>[v.nominee_id,Number(v.vote_count)||0]));
   const cMap=new Map((cats.data||[]).map(c=>[c.id,c]));
   privateResultRows=(people.data||[]).map(n=>({...n,category:cMap.get(n.category_id)?.title||'Categoria indisponível',categoryOrder:cMap.get(n.category_id)?.display_order??9999,votes:map.get(n.id)||0})).sort((a,b)=>a.categoryOrder-b.categoryOrder||a.category.localeCompare(b.category,'pt')||b.votes-a.votes||a.name.localeCompare(b.name,'pt'));
   const select=$('private-results-category'),chosen=select.value;select.innerHTML='<option value="">Todas as categorias</option>'+(cats.data||[]).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.title)+'</option>').join('');
   if(cMap.has(chosen))select.value=chosen;
   say('private-results-total','Total confirmado (inclui vouchers e nomeados eliminados): '+[...map.values()].reduce((a,b)=>a+b,0).toLocaleString('pt-PT')+' votos');
   say('private-results-status','');renderPrivateResults();
  }catch(error){privateResultRows=[];say('private-results-total','');renderPrivateResults();say('private-results-status','Não foi possível carregar os resultados: '+(error.message||'erro desconhecido'))}
  finally{button.disabled=false}
 }
 $('refresh-private-results')?.addEventListener('click',loadPrivateResults);
 $('private-results-category')?.addEventListener('change',renderPrivateResults);

 currentSession();
})();