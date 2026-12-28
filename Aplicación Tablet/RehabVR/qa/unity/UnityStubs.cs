// Dobles de prueba, NO copiar a Assets. Compilan el logger real sin Unity ni red.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Text.Json;
namespace UnityEngine {
 public class Component { public object Linked; public T GetComponent<T>() where T:class => Linked as T; }
 public class MonoBehaviour:Component { public bool isActiveAndEnabled=true; public void StopAllCoroutines() {} public object StartCoroutine(IEnumerator iterator) { Harness.Drain(iterator); return null; } }
 public class DefaultExecutionOrder:Attribute { public DefaultExecutionOrder(int n){} }
 public class DisallowMultipleComponent:Attribute {}
 public class MinAttribute:Attribute { public MinAttribute(float n){} }
 public class RangeAttribute:Attribute { public RangeAttribute(float a,float b){} }
 public class TooltipAttribute:Attribute { public TooltipAttribute(string s){} }
 public class ContextMenu:Attribute { public ContextMenu(string s){} }
 public static class Application { public static string persistentDataPath; }
 public static class Time { public static float realtimeSinceStartup=100; }
 public static class Mathf { public static float Max(float a,float b)=>Math.Max(a,b); public static int Clamp(int n,int a,int b)=>Math.Clamp(n,a,b); }
 public static class JsonUtility { public static T FromJson<T>(string s)=>JsonSerializer.Deserialize<T>(s,new JsonSerializerOptions{IncludeFields=true}); }
}
namespace UnityEngine.Scripting { public class PreserveAttribute:Attribute {} }
namespace UnityEngine.Networking {
 public class UnityWebRequestAsyncOperation {}
 public class UploadHandlerRaw { public byte[] data; public UploadHandlerRaw(byte[] data){this.data=data;} }
 public class DownloadHandlerBuffer { public string text; }
 public class UnityWebRequest:IDisposable {
  public readonly string url, method; public UploadHandlerRaw uploadHandler; public DownloadHandlerBuffer downloadHandler;
  public int timeout; public long responseCode; public bool disposed, aborted;
  public UnityWebRequest(string u,string m){url=u;method=m;}
  public void SetRequestHeader(string k,string v) {}
  public UnityWebRequestAsyncOperation SendWebRequest(){Harness.Network(this);return new UnityWebRequestAsyncOperation();}
  public void Abort(){aborted=true;} public void Dispose(){disposed=true;}
 }
}
namespace RehabScaption {
 public class TestEvent { private event Action action; public void AddListener(Action a){action+=a;} public void RemoveListener(Action a){action-=a;} public void Invoke(){action?.Invoke();} }
 public class RehabScaptionExercise:UnityEngine.MonoBehaviour {
  public enum Phase { Preview,Ready,Lifting,Lowering,Done }
  public Phase CurrentPhase=Phase.Lifting;public bool HasExternalSource,UsesSrdSensors;
  public string TelemetryStatus="";public int repsTotal=10, resets;
  public float armDirectionAngle=90,targetElevation=90,targetTolerance=12,maxPlaneDeviation=20,minExtensionRatio=.85f,maxAsymmetry=15,maxHeadDrift=.05f,minThumbUpDot=.6f,holdSeconds=1;
  public bool requireThumbUp=true;
  public TestEvent onRepetition=new TestEvent();
  public ScaptionFrame frame=new ScaptionFrame {cycleId=Guid.NewGuid().ToString(),phase="Lifting",left=new ScaptionArm {tracked=true,elevation=0,plane=0,extension=1,thumb=1},right=new ScaptionArm {tracked=true,elevation=90,plane=0,extension=1,thumb=1},evaluated=true,postureCorrect=true,compensating=false,headDrift=0,repetitions=0,holdElapsed=0};
  public ScaptionFrame CaptureFrame(bool repetition)=>frame;
  public void ResetAll(){resets++;frame.cycleId=Guid.NewGuid().ToString();}
 }
}
namespace RehabWall.SRD {
 public class SRDSession { public string id=Guid.NewGuid().ToString(),patient_id,status="en_progreso"; }
 public class ProtocolState { public string session_id,server_now=DateTimeOffset.UtcNow.ToString("O"),phase="trabajo"; public int current_series=1; }
 public class SRDSessionProtocol { public bool Fresh=true; public ProtocolState Current=new ProtocolState(); }
 public class SRDPostureSender:UnityEngine.Component {
  public bool IsSignedIn=true; public string AccessTokenForLogger,BaseUrlForLogger="https://example.invalid",PublicKeyForLogger="fake-test-key";
  public SRDSession SelectedSession=new SRDSession(); public object exercise;
 }
 public static class SRDJson { public static bool TryArray<T>(string s,out T[] a){try {a=UnityEngine.JsonUtility.FromJson<T[]>(s);return a!=null;}catch {a=null;return false;}} }
}
