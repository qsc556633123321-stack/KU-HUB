using UnityEngine;
using UnityEngine.Networking;
using System.Collections;
using System;
public sealed class AccessMenu:MonoBehaviour{
 [Serializable] public class Feature{public string name; public string key; public bool allowed;}
 [Serializable] class Envelope{public Feature[] data;}
 public IEnumerator Refresh(string httpsOrigin,string product,string accessToken,Action<Feature[]> replace){
    replace(Array.Empty<Feature>());
    var uri=new Uri(httpsOrigin);
    if(uri.Scheme!="https" || !string.IsNullOrEmpty(uri.UserInfo)) yield break;
    using(var request=UnityWebRequest.Get(uri.GetLeftPart(UriPartial.Authority)+"/api/v1/products/"+Uri.EscapeDataString(product)+"/features")){
        request.timeout=12; request.redirectLimit=0;
        request.SetRequestHeader("Authorization","Bearer "+accessToken);
        request.SetRequestHeader("x-ku-version",Application.version);
        yield return request.SendWebRequest();
        if(request.result!=UnityWebRequest.Result.Success)yield break;
        var envelope=JsonUtility.FromJson<Envelope>(request.downloadHandler.text);
        if(envelope?.data!=null)replace(Array.FindAll(envelope.data,f=>f!=null && f.allowed));
    }
 }
}
