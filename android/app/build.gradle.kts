plugins {
    id("com.android.application")
}

val ledgerVariant = providers.gradleProperty("ledgerVariant").getOrElse("working")
val appId = when (ledgerVariant) {
    "working" -> "cn.ledger.mobile.preview.dev"
    "standalone" -> "cn.ledger.mobile.preview"
    "release" -> "cn.ledger.mobile"
    else -> error("Unknown ledgerVariant: $ledgerVariant")
}

// Both the Android components and the shortcuts historically use the installed package name.
val generated = layout.buildDirectory.dir("generated/ledger/$ledgerVariant")
val cleanLedgerInputs = tasks.register<Delete>("cleanLedgerInputs") {
    delete(generated)
}
val prepareLedger = tasks.register<Exec>("prepareLedger") {
    dependsOn(cleanLedgerInputs)
    workingDir = rootDir
    commandLine(providers.environmentVariable("LEDGER_PYTHON").getOrElse("python"),
        "-B", "build.py", "prepare", ledgerVariant, appId)
    outputs.dir(generated)
    outputs.upToDateWhen { false }
}

android {
    namespace = appId
    compileSdk = 35

    defaultConfig {
        applicationId = appId
        minSdk = 29
        targetSdk = 35
    }

    buildTypes.named("release") {
        vcsInfo.include = false
        isMinifyEnabled = true
        isShrinkResources = false
        proguardFiles("ledger.pro")
    }

    sourceSets.named("main") {
        val dir = generated.get().asFile
        manifest.srcFile(dir.resolve("AndroidManifest.xml"))
        res.directories.apply { clear(); add(dir.resolve("res").path) }
        assets.directories.apply { clear(); add(dir.resolve("assets").path) }
        kotlin.directories.apply { clear(); add(dir.resolve("kotlin").path) }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Signing is isolated in build.py and in the publish job. Never generate a debug keystore.
androidComponents.beforeVariants(androidComponents.selector().withBuildType("debug")) { it.enable = false }
tasks.named("preBuild") { dependsOn(prepareLedger) }

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}

// This app only builds a release variant. Keep host tests independent of a device or signing.
androidComponents.beforeVariants(androidComponents.selector().withBuildType("release")) { variant ->
    variant.hostTests[com.android.build.api.variant.HostTestBuilder.UNIT_TEST_TYPE]?.apply {
        enable = true
        includeAndroidResources = true
    }
}

// CI has already verified the SDK jars. Local runs retain Robolectric's normal resolver.
providers.environmentVariable("LEDGER_ROBOLECTRIC_DIR").orNull?.let { sdkDir ->
    tasks.withType<Test>().configureEach {
        systemProperty("robolectric.offline", "true")
        systemProperty("robolectric.dependency.dir", sdkDir)
    }
}
