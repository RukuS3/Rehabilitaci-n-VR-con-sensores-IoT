package cl.srd.rehabvriot;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

@CapacitorPlugin(name = "SavePdf")
public class SavePdfPlugin extends Plugin {
    private volatile boolean pending = false;
    @PluginMethod
    public void save(PluginCall call) {
        if (pending) { call.reject("Ya hay un PDF esperando destino."); return; }
        String encoded = call.getString("base64", "");
        if (encoded.isEmpty() || encoded.length() > 28_000_000) {
            call.reject("El PDF está vacío o supera el límite de 20 MB."); return;
        }
        String name = call.getString("fileName", "RehabVR.pdf").replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!name.endsWith(".pdf")) name += ".pdf";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/pdf");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        pending = true;
        try { startActivityForResult(call, intent, "pdfDestination"); }
        catch (Exception error) { pending = false; call.reject("No se pudo abrir el selector de archivos.", error); }
    }
    @ActivityCallback
    private void pdfDestination(PluginCall call, ActivityResult result) {
        if (call == null) { pending = false; return; }
        if (result.getResultCode() != Activity.RESULT_OK) {
            pending = false;
            JSObject response = new JSObject(); response.put("cancelled", true); call.resolve(response); return;
        }
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (uri == null) { pending = false; call.reject("No se recibió una ubicación para el PDF."); return; }
        execute(() -> {
            try {
                byte[] bytes = Base64.decode(call.getString("base64", ""), Base64.DEFAULT);
                if (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' || bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-')
                    throw new IllegalArgumentException("Contenido PDF no válido");
                try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "w")) {
                    if (stream == null) throw new java.io.IOException("Destino no disponible");
                    stream.write(bytes); stream.flush();
                }
                JSObject response = new JSObject(); response.put("cancelled", false); call.resolve(response);
            } catch (Exception error) { call.reject("No se pudo guardar el PDF en la ubicación elegida.", error); }
            finally { pending = false; }
        });
    }
}
