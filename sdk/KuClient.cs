using System;
using System.Threading;
using System.Threading.Tasks;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace KuHub;
public interface IDeviceKey {
    string PublicKeyPem { get; }
    Task<string> SignBase64Async(string nonce, CancellationToken ct);
}
public interface ISessionBroker {
    Task<string> LoginAsync(CancellationToken ct);
    Task RevokeAsync(string token, CancellationToken ct);
}
public sealed class KuClient : IDisposable {
    readonly HttpClient http = new(new HttpClientHandler { AllowAutoRedirect=false,UseCookies=false }) { Timeout=TimeSpan.FromSeconds(12) };
    readonly string product;
    string? token;
    public KuClient(Uri origin,string product,string version) {
        if(!Regex.IsMatch(product,@"\A[A-Za-z0-9_-]+\z") || !string.IsNullOrEmpty(origin.UserInfo) ||
           !(origin.Scheme=="https" || origin.Scheme=="http" && origin.IsLoopback)) throw new ArgumentException();
        this.product=product;
        http.BaseAddress=new Uri(origin,"/api/v1/");
        http.DefaultRequestHeaders.Add("x-ku-version",version);
    }
    public async Task LoginAsync(ISessionBroker broker,CancellationToken ct=default){
        token=null;
        token=await broker.LoginAsync(ct);
    }
    public async Task LogoutAsync(ISessionBroker broker,CancellationToken ct=default){
        var previous=Interlocked.Exchange(ref token,null);
        if(previous!=null)await broker.RevokeAsync(previous,ct);
    }
    async Task<JsonElement> Call(string path,CancellationToken ct,object? body=null,IDeviceKey? key=null,string? device=null,Guid? operation=null){
        using var request=new HttpRequestMessage(body==null?HttpMethod.Get:HttpMethod.Post,path);
        request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token??throw new UnauthorizedAccessException());
        if(operation!=null)request.Headers.Add("idempotency-key",operation.ToString());
        if(body!=null)request.Content=JsonContent.Create(body);
        if(key!=null){
            var nonce=await Nonce(ct);
            request.Headers.Add("x-ku-device",device??throw new ArgumentException());
            request.Headers.Add("x-ku-nonce",nonce);
            request.Headers.Add("x-ku-signature",await key.SignBase64Async(nonce,ct));
        }
        using var response=await http.SendAsync(request,ct);
        if((int)response.StatusCode==401)token=null;
        response.EnsureSuccessStatusCode();
        var document=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        if(document.TryGetProperty("error",out _))throw new UnauthorizedAccessException();
        return document.GetProperty("data");
    }
    async Task<string> Nonce(CancellationToken ct)=>(await Call("devices/challenge",ct,new{product})).GetProperty("nonce").GetString()??throw new JsonException();
    public Task<JsonElement> MeAsync(CancellationToken ct=default)=>Call("me",ct);
    public Task<JsonElement> LicensesAsync(CancellationToken ct=default)=>Call("me/licenses",ct);
    public Task<JsonElement> DevicesAsync(CancellationToken ct=default)=>Call("me/devices",ct);
    public Task<JsonElement> AccessAsync(CancellationToken ct=default,IDeviceKey? key=null,string? device=null)=>Call($"products/{product}/access",ct,null,key,device);
    public Task<JsonElement> FeaturesAsync(CancellationToken ct=default,IDeviceKey? key=null,string? device=null)=>Call($"products/{product}/features",ct,null,key,device);
    public Task<JsonElement> ExecuteAsync(string feature,CancellationToken ct=default,IDeviceKey? key=null,string? device=null,Guid? operation=null)=>Call($"products/{product}/execute",ct,new{product,key=feature},key,device,operation??Guid.NewGuid());
    public Task<JsonElement> LatestAsync(CancellationToken ct=default,string channel="stable")=>Call($"products/{product}/latest?channel="+Uri.EscapeDataString(channel),ct);
    public Task<JsonElement> RevokeAsync(string id,CancellationToken ct=default)=>Call("devices/revoke",ct,new{product,id});
    public async Task<JsonElement> RegisterAsync(string name,string platform,string version,IDeviceKey key,CancellationToken ct=default){
        var nonce=await Nonce(ct);
        return await Call("devices/register",ct,new{product,name,platform,version,nonce,publicKey=key.PublicKeyPem,signature=await key.SignBase64Async(nonce,ct)});
    }
    public void Dispose(){token=null;http.Dispose();}
}
