import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// ---- Web app address (the Seetaram Hisab server on IIS) ----
val appUrl: String = ((project.findProperty("APP_URL") as String?)?.trim() ?: error("APP_URL missing in gradle.properties")).trimEnd('/')
val appHost: String = Regex("^https://([a-z0-9.-]+)$").find(appUrl)?.groupValues?.get(1)
    ?: error("APP_URL must look like https://your.domain (https, no path)")
val legacyHosts: String = ((project.findProperty("LEGACY_HOSTS") as String?) ?: "").split(",").map { it.trim().lowercase() }.filter { Regex("^[a-z0-9.-]+$").matches(it) }.joinToString(",")

// ---- Optional release signing (android/keystore.properties, never committed) ----
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply { if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) } }
val hasReleaseKeystore = keystorePropsFile.exists()

android {
    namespace = "com.personalinventory.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.personalinventory.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 17
        versionName = "3.4.0"
        // phones only (ARM): leaves out the x86 copies of the QR reader, which only emulators use (saves about 12 MB)
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }

        buildConfigField("String", "APP_URL", "\"$appUrl\"")
        buildConfigField("String", "APP_HOST", "\"$appHost\"")
        buildConfigField("String", "LEGACY_HOSTS", "\"$legacyHosts\"")
        manifestPlaceholders["legacyHost"] = legacyHosts.split(",").firstOrNull { it.isNotBlank() } ?: appHost
        manifestPlaceholders["appHost"] = appHost
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasReleaseKeystore) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
        viewBinding = true
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

// Robolectric launch tests run offline: Gradle fetches the simulated Android jar once.
val robolectricRuntime: Configuration by configurations.creating
val robolectricDeps = layout.buildDirectory.dir("robolectric-deps")
val copyRobolectricDeps by tasks.registering(Copy::class) {
    from(robolectricRuntime)
    into(robolectricDeps)
}
tasks.withType<Test>().configureEach {
    dependsOn(copyRobolectricDeps)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", robolectricDeps.get().asFile.absolutePath)
}

dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("com.google.android.material:material:1.13.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.recyclerview:recyclerview:1.4.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.exifinterface:exifinterface:1.4.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("androidx.camera:camera-camera2:1.5.1")
    implementation("androidx.camera:camera-lifecycle:1.5.1")
    implementation("androidx.camera:camera-view:1.5.1")
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    // QR labels: Google ML Kit barcode scanning with the model inside the app (works offline, free)
    implementation("com.google.mlkit:barcode-scanning:17.3.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("androidx.test:core-ktx:1.7.0")
    robolectricRuntime("org.robolectric:android-all-instrumented:15-robolectric-13954326-i7") { isTransitive = false }
}
