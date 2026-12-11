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
        versionCode = 2
        versionName = "2.0"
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

/**
 * The APK carries the web player: `npm run build` writes ../out, and this copies
 * it into assets/web so the phone can host the UI with no network at all.
 */
val bundleWeb = tasks.register<Copy>("bundleWeb") {
    from(rootProject.file("../out"))
    into("src/main/assets/web")
}

tasks.named("preBuild") {
    dependsOn(bundleWeb)
}
