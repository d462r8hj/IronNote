// Bridge to the Rust core (ironnote_ffi.dll): one JSON request in, one JSON answer out.
// Records use the camelCase JSON of ironnote.json (docs/SYNC.md).
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace IronNote;

public sealed class CoreException(string message) : Exception(message);

public static class Core
{
    [DllImport("ironnote_ffi", CallingConvention = CallingConvention.Cdecl)]
    static extern IntPtr in_call(byte[] utf8Json);

    [DllImport("ironnote_ffi", CallingConvention = CallingConvention.Cdecl)]
    static extern void in_free(IntPtr answer);

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    /// Sends `{"cmd": ..., ...}` and returns the `data` of the answer.
    public static JsonNode? Call(string cmd, object? args = null)
    {
        var req = args == null ? new JsonObject() : JsonSerializer.SerializeToNode(args, Json) as JsonObject ?? new JsonObject();
        req["cmd"] = cmd;
        var bytes = Encoding.UTF8.GetBytes(req.ToJsonString() + "\0");
        var ptr = in_call(bytes);
        if (ptr == IntPtr.Zero) throw new CoreException("No answer from the core");
        string answer;
        try { answer = Marshal.PtrToStringUTF8(ptr) ?? ""; }
        finally { in_free(ptr); }
        var root = JsonNode.Parse(answer) as JsonObject ?? throw new CoreException("Invalid answer from the core");
        if (root["ok"]?.GetValue<bool>() == true) return root["data"];
        throw new CoreException(root["error"]?.GetValue<string>() ?? "Unknown error");
    }

    public static T? Get<T>(string cmd, object? args = null)
    {
        var data = Call(cmd, args);
        return data is null ? default : data.Deserialize<T>(Json);
    }

    public static List<T> List<T>(string cmd, object? args = null) => Get<List<T>>(cmd, args) ?? new List<T>();
}
