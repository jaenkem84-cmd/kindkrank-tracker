package de.kindkrank.sprachbefehl;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** Real launcher app. Assistant indexes this label; an activity-alias in the main app is not enough. */
public class OpenVoiceActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("kindkrank://voice"));
        open.setPackage("de.kindkrank.tracker");
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(open);
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Familien-Gesundheit ist nicht installiert.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
