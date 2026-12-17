using KuHub;
using System.Diagnostics;
static string Env(string k)=>Environment.GetEnvironmentVariable(k)??throw new InvalidOperationException(k);
if(args.Length==0){Console.WriteLine("Run from project root with -- login. See SDK guide.");return;}
var broker=new Browser();
using var ku=new KuClient(new Uri(Env("KU_API")),Env("KU_PRODUCT"),Env("KU_VERSION"));
using var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(4));
await ku.LoginAsync(broker,timeout.Token);
try{
    foreach(var item in (await ku.FeaturesAsync(timeout.Token)).EnumerateArray())
        if(item.GetProperty("allowed").GetBoolean())Console.WriteLine(item.GetProperty("name").GetString());
}finally{await ku.LogoutAsync(broker,timeout.Token);}

sealed class Browser: ISessionBroker{
    static async Task<string> Invoke(string? previous,CancellationToken ct){
        using var proc=Process.Start(new ProcessStartInfo("node","sdk/windows/broker.mjs"){
            UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardInput=true
        })??throw new InvalidOperationException();
        await proc.StandardInput.WriteLineAsync(previous??"");
        proc.StandardInput.Close();
        var result=await proc.StandardOutput.ReadToEndAsync(ct);
        await proc.WaitForExitAsync(ct);
        if(proc.ExitCode!=0||string.IsNullOrEmpty(result))throw new UnauthorizedAccessException();
        return result;
    }
    public Task<string> LoginAsync(CancellationToken ct)=>Invoke(null,ct);
    public async Task RevokeAsync(string token,CancellationToken ct){await Invoke(token,ct);}
}
