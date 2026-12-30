// Starter Kotlin 2.5.0 + Gradle 9.9.4 build snippet.
// Adapt plugins for Android (`com.android.application` / `com.android.library`) when using mobile or native-module.

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "2.5.0"
    id("dev.detekt") version "2.0.0-alpha.8"
    jacoco
}

repositories {
    mavenCentral()
}

// Optional: replace the java/kotlin blocks below with a copied profile script:
// apply(from = "gradle/compiler.gradle.kts")

// Write deterministic gradle.lockfile with `./gradlew dependencies --write-locks`
// and verify checksums with `./gradlew --write-verification-metadata sha256 help`.
dependencyLocking {
    lockAllConfigurations()
}

java {
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_21)
        allWarningsAsErrors.set(true)
        freeCompilerArgs.addAll(
            // Stable in Kotlin 2.5.0: owns unused return value checking (check-answer) natively.
            "-Xreturn-value-checker=full",
            "-Xconsistent-data-class-copy-visibility",
            "-Xjsr305=strict",
        )
    }
}

detekt {
    // Do NOT add detekt-rules-ktlint-wrapper: ktlint 2.0.0 owns formatting exclusively.
    config.setFrom(files("config/detekt/detekt.yml"))
    buildUponDefaultConfig = false
}

jacoco {
    toolVersion = "0.8.16"
}

tasks.test {
    useJUnitPlatform()
    finalizedBy(tasks.jacocoTestReport)
}

tasks.jacocoTestCoverageVerification {
    dependsOn(tasks.jacocoTestReport)
    violationRules {
        rule {
            limit {
                counter = "LINE"
                value = "COVEREDRATIO"
                minimum = "0.90".toBigDecimal()
            }
        }
    }
}
