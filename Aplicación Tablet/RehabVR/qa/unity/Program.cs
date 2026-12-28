using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using RehabWall.SRD;
using RehabScaption;
using UnityEngine.Networking;

static class Harness {
 public static Action<UnityWebRequest> Network;
 public static Action AfterYield;
 public static void Drain(IEnumerator it) {
  try { while(it.MoveNext()) { if(it.Current is IEnumerator child) Drain(child); else AfterYield?.Invoke(); } }
  finally {(it as IDisposable)?.Dispose();}
 }
 public static object Call(object obj,string name,params object[] args)=>obj.GetType().GetMethod(name,BindingFlags.Instance|BindingFlags.NonPublic|BindingFlags.Public).Invoke(obj,args);
 public static void Check(bool value,string label){if(!value)throw new Exception(label);}
}
sealed class Fixture:IDisposable {
 public readonly string owner=Guid.NewGuid().ToString(),root=Path.Combine(Path.GetTempPath(),"scaption-test-"+Guid.NewGuid());
 public readonly SRDScaptionLogger logger=new SRDScaptionLogger();
 public readonly SRDPostureSender sender=new SRDPostureSender();
 public readonly RehabScaptionExercise exercise=new RehabScaptionExercise();
 public readonly SRDSessionProtocol protocol=new SRDSessionProtocol();
 public readonly HashSet<string> saved=new HashSet<string>();
 public readonly Dictionary<string,long> rejected=new Dictionary<string,long>();
 public string role="paciente"; public bool active=true;
 public long failure; public string failureCode="",failureMessage="";
 public bool loseAcknowledgement, malformedReceipt;
 public int posts;
 public string sampleErrorCode="22023",sampleErrorMessage="Hora de captura fuera de la sesión";
 public string Folder=>Path.Combine(root,"RehabScaptionTelemetry",owner);
 public Fixture() {
  UnityEngine.Application.persistentDataPath=root;
  sender.AccessTokenForLogger="header."+Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"sub\":\""+owner+"\"}")).TrimEnd('=')+".signature";
  sender.SelectedSession.patient_id=owner; sender.exercise=exercise; sender.Linked=protocol;
  protocol.Current.session_id=sender.SelectedSession.id;
  logger.sender=sender;logger.exercise=exercise;
  Harness.Network=Respond;Harness.AfterYield=null;
  Harness.Call(logger,"ChangeOwner",owner);
  RefreshProfile(); Harness.Call(logger,"UpdateClock");
  typeof(SRDScaptionLogger).GetField("_nextSample",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(logger,float.MaxValue);
  Harness.Call(logger,"LateUpdate");
  typeof(SRDScaptionLogger).GetField("_nextSample",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(logger,0f);
 }
 public void RefreshProfile()=>Harness.Drain((IEnumerator)Harness.Call(logger,"CheckProfile"));
 public void Flush()=>Harness.Drain((IEnumerator)Harness.Call(logger,"Flush"));
 public string Add(string id=null) {
  id=id??Guid.NewGuid().ToString(); string p=Path.Combine(Folder,id+".json");
  File.WriteAllText(p,JsonSerializer.Serialize(new{client_sample_id=id}));
  var list=(List<string>)typeof(SRDScaptionLogger).GetField("_pending",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(logger);
  list.Add(p);return id;
 }
 public void Respond(UnityWebRequest r) {
  if(r.method=="GET") {r.responseCode=200;r.downloadHandler.text=JsonSerializer.Serialize(new[]{new{role,active}});return;}
  if(r.url.Contains("preparar_elevacion_vr")){r.responseCode=200;r.downloadHandler.text=JsonSerializer.Serialize(new{session_id=sender.SelectedSession.id,exercise_id=Guid.NewGuid().ToString(),repetitions=8,series=2});return;}
  posts++;
  var payload=JsonDocument.Parse(r.uploadHandler.data);
  var ids=payload.RootElement.GetProperty("p_samples").EnumerateArray().Select(x=>x.GetProperty("client_sample_id").GetString()).ToArray();
  if(failure>0) {r.responseCode=failure;r.downloadHandler.text=JsonSerializer.Serialize(new{code=failureCode,message=failureMessage});return;}
  var bad=ids.FirstOrDefault(x=>rejected.ContainsKey(x));
  if(bad!=null){r.responseCode=rejected[bad];r.downloadHandler.text=JsonSerializer.Serialize(new{code=sampleErrorCode,message=sampleErrorMessage});return;}
  foreach(var id in ids)saved.Add(id);
  if(loseAcknowledgement){r.responseCode=0;r.downloadHandler.text="";return;}
  r.responseCode=200;r.downloadHandler.text=malformedReceipt?"[]":JsonSerializer.Serialize(ids.Select(id=>new{client_sample_id=id,id=1}));
 }
 public void Dispose(){Harness.AfterYield=null;Directory.Delete(root,true);}
}
static class Program {
 static int passed;
 static void Test(string name,Action action){action();passed++;Console.WriteLine("PASS "+name);}
 static void Main() {
  Test("400/422: aislar una muestra y confirmar las restantes",()=>{
   foreach(long http in new long[]{400,422}) using(var f=new Fixture()) {
    var a=f.Add();var bad=f.Add();var b=f.Add();f.rejected[bad]=http;
    f.Flush();Harness.Check(f.saved.SetEquals(new[]{a,b}),"faltan válidas");
    Harness.Check(f.logger.PendingCount==0&&f.logger.RejectedCount==1&&f.logger.SentCount==2,"contadores");
    var files=Directory.GetFiles(Path.Combine(f.Folder,"Rejected"),"*.json");
    Harness.Check(files.Length==1&&File.ReadAllText(files[0]).Contains(bad),"rechazada no conservada");
    Harness.Check(Directory.GetFiles(Path.Combine(f.Folder,"Rejected"),"*.reason.txt").Length==1,"falta motivo");
    var restarted=new SRDScaptionLogger();Harness.Call(restarted,"ChangeOwner",f.owner);
    Harness.Check(restarted.PendingCount==0&&restarted.RejectedCount==1,"reinicio reencoló rechazo");
   }
  });
  Test("rechazos al inicio/final y todo inválido no traban el lote",()=>{
   using(var f=new Fixture()) {var ids=Enumerable.Range(0,12).Select(_=>f.Add()).ToArray();
    f.rejected[ids[0]]=400;f.rejected[ids[11]]=409; f.Flush();
    Harness.Check(f.saved.Count==10&&f.logger.PendingCount==0&&f.logger.RejectedCount==2,"aislamiento extremos");}
   using(var f=new Fixture()) {for(int i=0;i<8;i++)f.rejected[f.Add()]=400; f.Flush();
    Harness.Check(f.saved.Count==0&&f.logger.PendingCount==0&&f.logger.RejectedCount==8,"todo inválido");}
  });
  Test("401/403/404/429/500/503 conservan datos y reintentan automáticamente",()=>{
   foreach(long http in new long[]{401,403,404,429,500,503})using(var f=new Fixture()) {
    f.Add();f.Add();f.failure=http;f.failureCode=http==404?"PGRST202":http==403?"42501":"";
    f.failureMessage="El emisor debe iniciar sesión como paciente activo.";f.Flush();
    Harness.Check(f.logger.PendingCount==2&&f.logger.RejectedCount==0,"descartó error global "+http);
    Harness.Check(f.logger.Status.Contains("automático"),"falta recuperación visible");
    f.failure=0;f.RefreshProfile();UnityEngine.Time.realtimeSinceStartup+=90;
    f.protocol.Fresh=false; // no capturar una muestra adicional: prueba solo la recuperación pendiente.
    Harness.Call(f.logger,"LateUpdate");
    Harness.Check(f.saved.Count==2&&f.logger.PendingCount==0,"no se recuperó automáticamente "+http);
   }
  });
  Test("403 de una sesión ajena se aísla; no se confunde con RLS global",()=>{using(var f=new Fixture()){
   var bad=f.Add();var good=f.Add();f.rejected[bad]=403;f.sampleErrorCode="42501";f.sampleErrorMessage="Sesión no disponible para este paciente.";
   f.Flush();Harness.Check(f.saved.SetEquals(new[]{good})&&f.logger.RejectedCount==1&&f.logger.PendingCount==0,"rechazo individual 403");
  }});
  Test("error desconocido 400 no elimina datos",()=>{using(var f=new Fixture()){
   f.Add();f.failure=400;f.failureCode="PGRST204";f.Flush();
   Harness.Check(f.logger.PendingCount==1&&f.logger.RejectedCount==0,"quarantine global schema error");
  }});
  Test("respuesta perdida / confirmación inválida conserva cola e idempotencia",()=>{
   foreach(bool malformed in new[]{false,true})using(var f=new Fixture()) {
    f.Add();f.Add();f.loseAcknowledgement=!malformed;f.malformedReceipt=malformed;f.Flush();
    Harness.Check(f.saved.Count==2&&f.logger.PendingCount==2,"no conservó recibo incierto");
    f.loseAcknowledgement=f.malformedReceipt=false;f.Flush();
    Harness.Check(f.saved.Count==2&&f.logger.PendingCount==0,"reintento duplicado o pendiente");
   }
  });
  Test("JSON local corrupto se aparta y no impide válidos",()=>{using(var f=new Fixture()){
   var bad=f.Add();File.WriteAllText(Path.Combine(f.Folder,bad+".json"),"invalid-json");var good=f.Add();f.Flush();
   Harness.Check(f.saved.SetEquals(new[]{good})&&f.logger.RejectedCount==1&&f.logger.PendingCount==0,"corrupto bloqueó");
  }});
  Test("fallo al apartar conserva original y permite enviar las otras muestras",()=>{using(var f=new Fixture()){
   var bad=f.Add();var good=f.Add();f.rejected[bad]=400;File.WriteAllText(Path.Combine(f.Folder,"Rejected"),"obstáculo de prueba");
   f.Flush();Harness.Check(f.saved.Contains(good)&&f.logger.PendingCount==1&&File.Exists(Path.Combine(f.Folder,bad+".json")),"pérdida por fallo IO");
   Harness.Check(f.logger.Status.Contains("No se pudo apartar"),"ocultó aviso de almacenamiento");
  }});
  Test("cuenta kinesiólogo: sin captura y motivo visible",()=>{using(var f=new Fixture()){
   f.role="kinesiologo";f.RefreshProfile();Harness.Call(f.logger,"Capture","periodic");Harness.Call(f.logger,"PublishStatus");
   Harness.Check(f.logger.PendingCount==0&&f.exercise.TelemetryStatus.Contains("cuenta kinesiologo"),"aviso kine ausente");
  }});
  Test("otro paciente e inactivo: sin captura y mensaje específico",()=>{using(var f=new Fixture()){
   f.sender.SelectedSession.patient_id=Guid.NewGuid().ToString();Harness.Call(f.logger,"Capture","periodic");
   Harness.Check(f.logger.Status.Contains("otro paciente")&&f.logger.PendingCount==0,"no identifica dueño");
   f.active=false;f.RefreshProfile();Harness.Call(f.logger,"Capture","periodic");
   Harness.Check(f.logger.Status.Contains("inactiva")&&f.logger.PendingCount==0,"no identifica inactivo");
  }});
  Test("payload real conserva cero y null y contiene solo los 36 campos acordados",()=>{using(var f=new Fixture()){
   Harness.Call(f.logger,"Capture","periodic");
   var first=Directory.GetFiles(f.Folder,"*.json").Single();
   var row=JsonDocument.Parse(File.ReadAllText(first)).RootElement;
   Harness.Check(row.GetProperty("left_elevation_deg").GetDouble()==0,"cero perdido");
   Harness.Check(row.EnumerateObject().Count()==36&&!row.TryGetProperty("sensor_id",out _),"contrato");
   File.WriteAllText(Path.Combine(AppContext.BaseDirectory,"payload-elevacion.json"),File.ReadAllText(first));
   f.exercise.frame.left=new ScaptionArm();f.exercise.frame.evaluated=false;f.exercise.frame.postureCorrect=null;f.exercise.frame.compensating=null;f.exercise.frame.headDrift=null;
   Harness.Call(f.logger,"Capture","periodic");
   var rows=Directory.GetFiles(f.Folder,"*.json").Select(p=>JsonDocument.Parse(File.ReadAllText(p)).RootElement).ToArray();
   Harness.Check(rows.Any(r=>r.GetProperty("left_elevation_deg").ValueKind==JsonValueKind.Null&&r.GetProperty("posture_correct").ValueKind==JsonValueKind.Null),"null perdido");
   f.failure=503;f.Flush();Harness.Call(f.logger,"Capture","periodic");Harness.Check(f.logger.Status.Contains("HTTP 503"),"ocultó error");
  }});
  Test("pauta asignada, cambio de serie y sesión reinician el ciclo",()=>{using(var f=new Fixture()){
   Harness.Check(f.exercise.repsTotal==8,"ignoró pauta");var cycle=f.exercise.frame.cycleId;
   f.protocol.Current.current_series=2;Harness.Call(f.logger,"LateUpdate");Harness.Check(cycle!=f.exercise.frame.cycleId,"no reinició serie");
   cycle=f.exercise.frame.cycleId;f.sender.SelectedSession.id=Guid.NewGuid().ToString();f.protocol.Current.session_id=f.sender.SelectedSession.id;
   Harness.Call(f.logger,"LateUpdate");Harness.Check(cycle!=f.exercise.frame.cycleId,"no reinició sesión");
  }});
  Test("no usa sensor externo ni el emisor antiguo; no registra repeticiones en descanso",()=>{using(var f=new Fixture()){
   f.exercise.HasExternalSource=true;Harness.Call(f.logger,"Capture","periodic");Harness.Check(f.logger.PendingCount==0&&f.logger.Status.Contains("armSource"),"fuente externa");
   f.exercise.HasExternalSource=false;f.exercise.UsesSrdSensors=true;Harness.Call(f.logger,"Capture","periodic");Harness.Check(f.logger.PendingCount==0&&f.logger.Status.Contains("useSrdSensors"),"emisor antiguo");
   f.exercise.UsesSrdSensors=false;f.protocol.Current.phase="descanso";Harness.Call(f.logger,"OnRepetition");Harness.Check(f.logger.PendingCount==0,"repetición descanso");
  }});
  Test("salir de cuenta durante envío no borra los archivos pendientes",()=>{using(var f=new Fixture()){
   f.Add();Harness.AfterYield=()=>{Harness.AfterYield=null;Harness.Call(f.logger,"ChangeOwner","");};f.Flush();
   Harness.Check(Directory.GetFiles(f.Folder,"*.json").Length==1,"borró sin cuenta");
  }});
  Test("límite de lote 30 conserva las demás hasta próximo envío",()=>{using(var f=new Fixture()){
   for(int i=0;i<45;i++)f.Add();f.Flush();Harness.Check(f.logger.PendingCount==15&&f.saved.Count==30,"lote no limitado");
   f.Flush();Harness.Check(f.logger.PendingCount==0&&f.saved.Count==45,"perdió segundo lote");
  }});
  Test("URL inválida y protocolo ausente explican la falta de captura",()=>{using(var f=new Fixture()){
   f.sender.BaseUrlForLogger="http://example.invalid";Harness.Call(f.logger,"Capture","periodic");
   Harness.Check(f.logger.Status.Contains("URL HTTPS")&&f.logger.PendingCount==0,"URL sin aviso");
   f.sender.BaseUrlForLogger="https://example.invalid";f.sender.Linked=null;Harness.Call(f.logger,"Capture","periodic");
   Harness.Check(f.logger.Status.Contains("falta SRDSessionProtocol")&&f.logger.PendingCount==0,"protocolo sin aviso");
  }});
  Console.WriteLine("TOTAL: "+passed+" pruebas aprobadas. Logger real; Unity/red sustituidos por dobles de prueba.");
 }
}
