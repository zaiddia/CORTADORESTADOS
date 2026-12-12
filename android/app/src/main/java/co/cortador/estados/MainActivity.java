package co.cortador.estados;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WhatsAppStatusPlugin.class);
        registerPlugin(DownloaderPlugin.class);
        registerPlugin(MusicAIPlugin.class);
        registerPlugin(WhisperPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
