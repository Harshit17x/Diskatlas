package com.diskatlas.app

import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.isNavigationBarContrastEnforced = false

    // Older web views do not tell the page where the system bars and the keyboard are, so the page
    // only gets the space between them.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val taken = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
      WindowInsetsCompat.CONSUMED
    }

    val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    setDarkBars(night == Configuration.UI_MODE_NIGHT_YES)
  }

  /** The page has its own light and dark setting, which can differ from the phone's. */
  fun setDarkBars(dark: Boolean) {
    window.decorView.setBackgroundColor(
      ContextCompat.getColor(this, if (dark) R.color.canvas_dark else R.color.canvas_light)
    )
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
  }
}
