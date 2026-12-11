plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.syncbeat.live"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.syncbeat.live"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = false
    }
}

dependencies {
    // QR generation only. Audio is framework MediaCodec/AudioTrack, discovery is
    // the platform NSD service: no NDK, no Oboe, no player libraries.
    implementation("com.google.zxing:core:3.5.3")
}
