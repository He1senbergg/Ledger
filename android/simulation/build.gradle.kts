plugins { kotlin("jvm") }

kotlin { jvmToolchain(17) }

dependencies { testImplementation("junit:junit:4.13.2") }

kotlin.sourceSets.test {
    kotlin.srcDir(rootProject.layout.projectDirectory.dir("app/src/main/kotlin/cn/ledger/check7"))
    kotlin.include("AtlasMap.kt", "WebAssets.kt", "GitHubScope.kt", "**/*Test.kt")
}

tasks.test { exclude("**/WebTest.class") }


tasks.withType<Test>().configureEach {
    useJUnit()
    enableAssertions = true
    systemProperty("file.encoding", "UTF-8")
    testLogging {
        events("passed", "failed", "skipped")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

tasks.register<Test>("webTest") {
    description = "Compare packaged pages against the snapshot supplied by working/tests/web.py."
    group = "verification"
    dependsOn(tasks.test)
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    include("**/WebTest.class")
    workingDir = rootDir.parentFile
    systemProperty("ledger.pages", providers.gradleProperty("ledgerPages").orElse(".").get())
    // The APK and page snapshot are external inputs, possibly regenerated under the same name.
    outputs.upToDateWhen { false }
}
