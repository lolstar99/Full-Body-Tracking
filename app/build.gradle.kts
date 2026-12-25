plugins {
    id("com.android.application")
}
android {
    namespace = "com.fullbody.vr"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.fullbody.vr"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    androidResources { noCompress += listOf("task", "glb") }
}
dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
}
