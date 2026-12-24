// Legacy custom-auth API retired in AgendaGo v2.0.0.
// Keeping this route as an explicit tombstone prevents stale clients from
// reaching the former username/password + service-role implementation.
export default function handler(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Allow','POST');
  return res.status(410).json({ok:false,error:'Esta API foi desativada. Atualize o AgendaGo para a versão 2.0.0.'});
}
