import org.gradle.api.tasks.bundling.Zip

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

// No libraries: the whole app is framework WebView + NSD + sockets.
dependencies {}

/**
 * The APK carries the web player. `npm run build` writes ../out; this packs it
 * into a single asset, because aapt rewrites asset paths and silently drops
 * `_next/` when the files are shipped loose. SyncServer unpacks it on start.
 */
val bundleWeb = tasks.register<Zip>("bundleWeb") {
    from(rootProject.file("../out"))
    archiveFileName.set("web.zip")
    destinationDirectory.set(file("src/main/assets"))
}

tasks.named("preBuild") {
    dependsOn(bundleWeb)
}
