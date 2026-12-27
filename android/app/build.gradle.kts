plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("org.jetbrains.kotlin.plugin.compose")
}
android {
  namespace = "com.nextube.app"
  compileSdk = 36
  defaultConfig {
    applicationId = "com.nextube.app"
    minSdk = 24
    targetSdk = 36
    versionCode = 3
    versionName = "1.0.2"
    buildConfigField("String", "API_BASE_URL", "\"https://nextube-api.onrender.com/api\"")
  }
  signingConfigs {
    create("release") {
      val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
      if (!ksPath.isNullOrBlank()) {
        storeFile = file(ksPath)
        storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("ANDROID_KEY_ALIAS")
        keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
      }
    }
  }
  buildTypes {
    release {
      isMinifyEnabled = false
      if (!System.getenv("ANDROID_KEYSTORE_PATH").isNullOrBlank()) {
        signingConfig = signingConfigs.getByName("release")
      }
    }
  }
  buildFeatures { compose = true; buildConfig = true }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  kotlinOptions { jvmTarget = "17" }
}
dependencies {
  implementation(platform("androidx.compose:compose-bom:2024.10.01"))
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.ui:ui-tooling-preview")
  implementation("androidx.activity:activity-compose:1.9.3")
  implementation("androidx.media3:media3-exoplayer:1.4.1")
  implementation("androidx.media3:media3-ui:1.4.1")
}
