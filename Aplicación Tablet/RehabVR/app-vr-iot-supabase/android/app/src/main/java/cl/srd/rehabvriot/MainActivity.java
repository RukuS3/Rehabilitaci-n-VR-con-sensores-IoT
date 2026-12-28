package cl.srd.rehabvriot;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SavePdfPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
