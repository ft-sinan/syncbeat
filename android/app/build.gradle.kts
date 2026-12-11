plugins {
    id("com.android.application")
}

android {
    namespace = "app.syncbeat.speaker"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.syncbeat.speaker"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Debug signing keeps `assembleRelease` installable without a keystore.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = false
    }
}

// No libraries: the whole speaker client is framework WebView + NsdManager.
dependencies {}
