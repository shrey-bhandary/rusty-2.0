package in.xenithfest.rusty;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "NativeTts")
public class NativeTtsPlugin extends Plugin {
    private TextToSpeech tts;
    private volatile boolean ready = false;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> {
            if (status == TextToSpeech.SUCCESS) {
                tts.setLanguage(Locale.US);
                ready = true;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String utteranceId) {
                        notifyListeners("ttsStart", new JSObject());
                    }
                    @Override public void onDone(String utteranceId) {
                        notifyListeners("ttsDone", new JSObject());
                    }
                    @Override public void onError(String utteranceId) {
                        notifyListeners("ttsDone", new JSObject());
                    }
                });
            }
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        float pitch = call.getFloat("pitch", 1.05f);
        float rate = call.getFloat("rate", 0.95f);
        if (!ready || tts == null || text == null || text.trim().isEmpty()) {
            call.reject("TTS not ready");
            return;
        }
        tts.setPitch(Math.max(0.5f, Math.min(2.0f, pitch)));
        tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, call.getFloat("volume", 1.0f));
        String id = UUID.randomUUID().toString();
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, id);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.handleOnDestroy();
    }
}
