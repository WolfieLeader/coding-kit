package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.lexer.KtTokens
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtClassOrObject
import org.jetbrains.kotlin.psi.KtDotQualifiedExpression
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtObjectDeclaration
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtTypeReference

object MobileNativeRules {
    private val MOBILE_AND_NATIVE = setOf(Profile.MOBILE, Profile.NATIVE_MODULE)
    private val NATIVE_ONLY = setOf(Profile.NATIVE_MODULE)

    val rules: List<RuleSpec> = listOf(
        RuleSpec(
            name = "mobile-insecure-storage",
            summary = "secret or token stored in plain SharedPreferences or unencrypted DataStore",
            profiles = MOBILE_AND_NATIVE,
            check = ::checkMobileInsecureStorage,
        ),
        RuleSpec(
            name = "android-runblocking-on-main",
            summary = "runBlocking called inside Activity, Fragment, ViewModel, @Composable, or main-thread callback",
            profiles = MOBILE_AND_NATIVE,
            check = ::checkAndroidRunBlockingOnMain,
        ),
        RuleSpec(
            name = "native-bridge-sync-blocking",
            summary = "synchronous Expo Function/Property, Nitro non-Promise, or blocking TurboModule doing blocking I/O or runBlocking",
            profiles = NATIVE_ONLY,
            check = ::checkNativeBridgeSyncBlocking,
        ),
        RuleSpec(
            name = "native-bridge-activity-leak",
            summary = "Activity, View, or ReactApplicationContext stored in a companion object, singleton object, or top-level field",
            profiles = NATIVE_ONLY,
            check = ::checkNativeBridgeActivityLeak,
        ),
    )

    // -------------------------------------------------------------------------
    // 31. mobile-insecure-storage
    // -------------------------------------------------------------------------

    private val ENCRYPTION_CALL_NAMES = setOf("encrypt", "Aead", "KeyStore", "AndroidKeyStore", "CryptoObject", "MasterKey")
    private val BUNDLE_RECEIVER_NAMES = setOf("bundle", "args", "arguments", "extras", "outstate", "savedinstancestate", "state")

    /** The address that a push service sends to. It lets nobody in, and the app reads it again at each start. */
    private val PUSH_TOKEN = Regex("""(?:.* )?(?:push|fcm|gcm)(?: device| notification| registration)? token""")

    private fun isStoredSecret(vararg names: String): Boolean =
        names.any { Names.isSecret(it) && !PUSH_TOKEN.matches(Names.words(it).joinToString(" ")) }

    private fun checkMobileInsecureStorage(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val topVals = source.ktFile.topLevelValInitializers()
        val fileHasRealEncryption = source.ktFile.hasCallNamed("encrypt") ||
            source.ktFile.hasReferenceNamed("Aead", "KeyStore", "AndroidKeyStore", "CryptoObject", "TinkConfig", "AeadConfig")
        val reports = mutableListOf<Report>()

        val encryptedVars = mutableSetOf<String>()
        for (prop in source.ktFile.descendants<KtProperty>()) {
            val init = prop.initializer ?: continue
            if (init.hasCallNamed("encrypt") || init.hasReferenceNamed("Aead", "CryptoObject")) {
                prop.name?.let { encryptedVars.add(it) }
            }
        }

        // 1. Plain SharedPreferences putString / putStringSet & DataStore updateData { set(key, secret) }
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.isInsideTestFunction()) continue
            val callee = call.calleeName()
            val locals = call.enclosingFunction()?.localValInitializers(topVals) ?: topVals

            if (callee == "putString" || callee == "putStringSet") {
                if (isBundleReceiver(call, locals)) continue
                val args = call.allArgExpressions()
                val keyExpr = args.getOrNull(0)
                val valExpr = args.getOrNull(1)?.unwrapParens()
                // Clearing a key with null is safe.
                if (valExpr == null || valExpr.text == "null") continue
                if (isEncryptedExpr(valExpr, encryptedVars)) continue
                val resolvedKey = keyExpr?.stringLiteralValue(locals).orEmpty()
                val keyRef = (keyExpr?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName().orEmpty()
                val valName = (valExpr as? KtNameReferenceExpression)?.getReferencedName()
                    ?: ((valExpr as? KtDotQualifiedExpression)?.selectorExpression as? KtNameReferenceExpression)?.getReferencedName()
                    ?: ""
                if (isStoredSecret(resolvedKey, keyRef, valName)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "secret written to plain SharedPreferences: encrypt with Tink + Android Keystore instead of storing plaintext credentials",
                        ),
                    )
                }
            }

            if (callee in setOf("stringPreferencesKey", "byteArrayPreferencesKey")) {
                val keyLit = call.allArgExpressions().firstOrNull()?.stringLiteralValue(locals).orEmpty()
                val propName = (call.parent as? KtProperty)?.name.orEmpty()
                if (isStoredSecret(keyLit, propName) && !fileHasRealEncryption) {
                    reports.add(
                        source.reportAt(
                            call,
                            "secret stored in unencrypted Jetpack DataStore key '${keyLit.ifEmpty { propName }}': encrypt payloads with Tink backed by Android Keystore",
                        ),
                    )
                }
            }

            // DataStore updateData / edit { prefs.set(KEY, secret) }
            if (callee == "set" && isInsideDataStoreMutation(call)) {
                val args = call.allArgExpressions()
                val keyExpr = args.getOrNull(0)
                val valExpr = args.getOrNull(1)?.unwrapParens()
                if (valExpr == null || valExpr.text == "null" || isEncryptedExpr(valExpr, encryptedVars)) continue
                val resolvedKey = keyExpr?.stringLiteralValue(locals).orEmpty()
                val keyRef = (keyExpr?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName().orEmpty()
                val valRef = (valExpr as? KtNameReferenceExpression)?.getReferencedName().orEmpty()
                if (isStoredSecret(resolvedKey, keyRef, valRef)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "plaintext secret written via DataStore updateData/edit: encrypt with Tink + Android Keystore first",
                        ),
                    )
                }
            }
        }

        // 2. dataStore.edit / updateData { prefs[TOKEN_KEY] = token }
        for (bin in source.ktFile.descendants<KtBinaryExpression>()) {
            if (bin.isInsideTestFunction()) continue
            if (bin.operationReference.text != "=") continue
            val leftArr = bin.left?.unwrapParens() as? org.jetbrains.kotlin.psi.KtArrayAccessExpression ?: continue
            if (!isInsideDataStoreMutation(bin)) continue
            val rightExpr = bin.right?.unwrapParens() ?: continue
            if (rightExpr.text == "null" || isEncryptedExpr(rightExpr, encryptedVars)) continue
            val locals = bin.enclosingFunction()?.localValInitializers(topVals) ?: topVals
            val idxExpr = leftArr.indexExpressions.firstOrNull()
            val resolvedKey = idxExpr?.stringLiteralValue(locals).orEmpty()
            val keyRef = (idxExpr?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName().orEmpty()
            val valRef = (rightExpr as? KtNameReferenceExpression)?.getReferencedName().orEmpty()
            if (isStoredSecret(resolvedKey, keyRef, valRef)) {
                reports.add(
                    source.reportAt(
                        bin,
                        "plaintext secret written into DataStore preferences: encrypt with Tink + Android Keystore first",
                    ),
                )
            }
        }
        return reports
    }

    private fun isEncryptedExpr(expr: KtExpression, encryptedVars: Set<String>): Boolean =
        expr.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in ENCRYPTION_CALL_NAMES } ||
            expr.descendantsAndSelf<KtNameReferenceExpression>().any { it.getReferencedName() in encryptedVars }

    private fun isBundleReceiver(call: KtCallExpression, locals: Map<String, KtExpression>): Boolean {
        val function = call.enclosingFunction()
        val receiver = call.resolvedReceiver()
        if (receiver == null || receiver.text == "this" || receiver.text == "this@${function?.name}") {
            return function?.receiverTypeReference.isBundle()
        }
        if (receiver.hasCallNamed("Bundle", "bundleOf")) return true
        val name = (receiver as? KtNameReferenceExpression)?.getReferencedName() ?: return false
        return name.lowercase() in BUNDLE_RECEIVER_NAMES ||
            function?.valueParameters?.firstOrNull { it.name == name }?.typeReference.isBundle() ||
            locals[name]?.hasCallNamed("Bundle", "bundleOf") == true
    }

    private fun KtTypeReference?.isBundle(): Boolean =
        this?.hasReferenceNamed("Bundle", "PersistableBundle", "SavedStateHandle") == true

    private fun isInsideDataStoreMutation(elem: PsiElement): Boolean {
        var cur = elem.parent
        while (cur != null && cur !is KtNamedFunction) {
            if (cur is KtCallExpression && cur.calleeName() in setOf("edit", "updateData")) {
                val recv = cur.receiverExpression()
                if (recv != null && recv.descendantsAndSelf<KtNameReferenceExpression>().any {
                        val n = it.getReferencedName().lowercase()
                        n.contains("datastore") || n.contains("store") || n.contains("prefs")
                    }
                ) {
                    return true
                }
            }
            cur = cur.parent
        }
        return false
    }

    // -------------------------------------------------------------------------
    // 32. android-runblocking-on-main
    // -------------------------------------------------------------------------

    private val ANDROID_UI_SUFFIXES = listOf(
        "Activity", "Fragment", "ViewModel", "Application", "Service",
        "BroadcastReceiver", "Dialog", "Layout", "View",
    )

    /** Android calls these on a thread of their own, and the rest of such a service (`onCreate`) on the main one. */
    private val BACKGROUND_CALLBACKS = mapOf(
        "FirebaseMessagingService" to setOf("onMessageReceived", "onNewToken", "onDeletedMessages"),
        "IntentService" to setOf("onHandleIntent"),
        "JobIntentService" to setOf("onHandleWork"),
        "WearableListenerService" to setOf("onMessageReceived", "onDataChanged", "onCapabilityChanged", "onChannelOpened"),
    )

    private val UI_LISTENER_INTERFACES = setOf(
        "OnClickListener", "OnLongClickListener", "OnTouchListener",
        "OnItemClickListener", "TextWatcher", "LifecycleEventObserver", "DefaultLifecycleObserver",
    )

    private fun checkAndroidRunBlockingOnMain(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (!source.ktFile.hasCallNamed("runBlocking")) return emptyList()
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.calleeName() != "runBlocking") continue
            if (call.isInsideTestFunction()) continue
            val dispatch = dispatchOf(call)
            if (dispatch == Dispatch.BACKGROUND) continue
            val enclosingFn = call.enclosingFunction()
            val enclosingCls = call.enclosingClassOrObject()
            val isComposable = enclosingFn?.hasAnnotationNamed("Composable") == true && !enclosingFn.isPreview()
            val superNames = enclosingCls?.superTypeShortNames().orEmpty()
            val uiSuper = superNames.firstOrNull { name ->
                ANDROID_UI_SUFFIXES.any(name::endsWith) && enclosingFn?.name !in BACKGROUND_CALLBACKS[name].orEmpty()
            }
            val listenerSuper = superNames.firstOrNull { it in UI_LISTENER_INTERFACES }
                ?.takeIf { enclosingFn?.hasModifier(KtTokens.OVERRIDE_KEYWORD) == true }
            val isMainDispatch = dispatch == Dispatch.MAIN
            if (isComposable || uiSuper != null || listenerSuper != null || isMainDispatch) {
                val where = when {
                    isComposable -> "@Composable function"
                    isMainDispatch -> "main-thread callback"
                    listenerSuper != null -> "$listenerSuper callback"
                    else -> uiSuper ?: "Android component"
                }
                reports.add(
                    source.reportAt(
                        call,
                        "runBlocking inside $where blocks the Android main thread and causes ANRs: use viewModelScope, lifecycleScope, or LaunchedEffect",
                    ),
                )
            }
        }
        return reports
    }

    private enum class Dispatch { MAIN, BACKGROUND }

    /** The thread that the innermost callback around [call] runs on, when its owner says so. */
    private fun dispatchOf(call: KtCallExpression): Dispatch? =
        generateSequence(call.parent) { it.parent }
            .takeWhile { it !is KtNamedFunction }
            .filterIsInstance<KtCallExpression>()
            .firstNotNullOfOrNull { owner ->
                when {
                    runsOnMain(owner) -> Dispatch.MAIN
                    runsInBackground(owner) -> Dispatch.BACKGROUND
                    else -> null
                }
            }

    private fun runsOnMain(call: KtCallExpression): Boolean {
        val name = call.calleeName()
        val receiver = call.receiverExpression()
        return name == "runOnUiThread" ||
            (name.startsWith("setOn") && name.endsWith("Listener")) ||
            (name == "withContext" && call.allArgExpressions().any { it.hasReferenceNamed("Main") }) ||
            (
                name in setOf("post", "postDelayed") && receiver != null && (
                    receiver.hasCallNamed("Handler", "getMainLooper") ||
                        receiver.hasReferenceNamed("mainHandler", "uiHandler") || isView(receiver)
                    )
                )
    }

    private val VIEW_WORDS = setOf("view", "button", "layout")

    private fun isView(receiver: KtExpression): Boolean {
        val name = receiver.text.substringAfterLast('.')
        val type = receiver.enclosingFunction()?.valueParameters?.firstOrNull { it.name == name }?.typeReference?.text.orEmpty()
        return listOf(name, type.trimEnd('?')).any { Names.words(it).lastOrNull() in VIEW_WORDS }
    }

    private fun runsInBackground(call: KtCallExpression): Boolean = when (call.calleeName()) {
        "thread" -> true
        "execute", "submit" -> call.receiverExpression()?.descendantsAndSelf<KtNameReferenceExpression>().orEmpty().any {
            val name = it.getReferencedName().lowercase()
            name.contains("executor") || name.contains("pool") || name.contains("background")
        }
        "launch", "async", "withContext" -> call.allArgExpressions().any { it.hasReferenceNamed("IO", "Default", "Unconfined") }
        else -> false
    }

    // -------------------------------------------------------------------------
    // 33. native-bridge-sync-blocking
    // -------------------------------------------------------------------------

    private val BLOCKING_BRIDGE_CALLS = setOf(
        "runBlocking", "sleep", "execute", "openConnection", "openStream",
        "readText", "readBytes", "readAllBytes", "readLines", "writeText", "writeBytes",
        "rawQuery", "execSQL", "getSharedPreferences",
    )

    private val BLOCKING_BRIDGE_TYPES = setOf(
        "FileInputStream", "FileOutputStream", "HttpURLConnection", "Socket", "ServerSocket",
    )

    /** `Function("copySync")` beside an `AsyncFunction("copy")`: the caller chose the one that blocks. */
    private fun hasAsyncTwin(call: KtCallExpression): Boolean {
        fun nameOf(definition: KtCallExpression) = definition.allArgExpressions().firstOrNull()?.stringLiteralValue().orEmpty()
        val name = nameOf(call).takeIf { it.endsWith("Sync") }?.removeSuffix("Sync") ?: return false
        return (call.parent as? KtBlockExpression)?.statements.orEmpty().any { statement ->
            statement.descendantsAndSelf<KtCallExpression>().firstOrNull { it.calleeName() == "AsyncFunction" }?.let(::nameOf) in setOf(name, name + "Async")
        }
    }

    private val ASYNC_DISPATCH_CALLS = setOf("launch", "async", "parallel", "thread", "execute", "submit")

    private fun checkNativeBridgeSyncBlocking(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()

        // Precompute same-file blocking helper functions (fixed-point).
        val allFunctions = source.ktFile.descendants<KtNamedFunction>().filter { !it.isTestFunction() }
        val blockingHelpers = mutableSetOf<String>()
        var changed = true
        while (changed) {
            changed = false
            for (fn in allFunctions) {
                val name = fn.name ?: continue
                if (name in blockingHelpers) continue
                val body = fn.bodyExpression ?: continue
                if (findSyncBlockingCall(body, blockingHelpers) != null) {
                    blockingHelpers.add(name)
                    changed = true
                }
            }
        }

        // 1. Expo Modules DSL: synchronous Function("name") { ... } and Property("name") { ... } / .get { ... }.
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            val callee = call.calleeName()
            val isExpoSync = callee == "Function" || callee == "Property" ||
                (callee == "get" && call.receiverExpression()?.hasCallNamed("Property") == true)
            if (!isExpoSync || hasAsyncTwin(call)) continue
            val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression() ?: continue
            val blocking = findSyncBlockingCall(lambda.bodyExpression ?: lambda, blockingHelpers)
            if (blocking != null) {
                reports.add(
                    source.reportAt(
                        blocking,
                        "synchronous Expo `$callee` runs on the JS thread and must not perform blocking work (${blocking.calleeName()}): use `AsyncFunction`",
                    ),
                )
            }
        }

        // 2. React Native TurboModule & Nitro Modules overrides/methods.
        for (fn in allFunctions) {
            val body = fn.bodyExpression ?: continue
            val isBlockingReactMethod = fn.annotationEntries.any { ann ->
                if (ann.shortName?.asString() != "ReactMethod") return@any false
                ann.valueArguments.any { arg ->
                    val name = arg.getArgumentName()?.asName?.asString()
                    val valText = arg.getArgumentExpression()?.unwrapParens()?.text
                    (name == null || name == "isBlockingSynchronousMethod") && valText == "true"
                }
            }
            if (isBlockingReactMethod) {
                val blocking = findSyncBlockingCall(body, blockingHelpers)
                if (blocking != null) {
                    reports.add(
                        source.reportAt(
                            blocking,
                            "`@ReactMethod(isBlockingSynchronousMethod = true)` blocks the JS thread: move blocking work (${blocking.calleeName()}) to an async Promise method",
                        ),
                    )
                }
                continue
            }

            val cls = fn.enclosingClassOrObject() ?: continue
            val superNames = cls.superTypeShortNames()
            val isNitroHybrid = superNames.any { it.startsWith("Hybrid") && it.endsWith("Spec") }
            val isTurboSpec = superNames.any { it.startsWith("Native") && it.endsWith("Spec") }
            if (!isNitroHybrid && !isTurboSpec) continue
            val isOverride = fn.modifierList?.text?.contains("override") == true
            if (!isOverride) continue

            val returnType = fn.typeReference?.text?.trim().orEmpty()
            val returnsPromise = returnType.startsWith("Promise<") || returnType == "Promise" ||
                isDirectPromiseAsyncBody(body)
            val hasPromiseParam = fn.valueParameters.any { it.typeReference?.text?.substringAfterLast('.')?.trim() == "Promise" }
            if (returnsPromise || hasPromiseParam) continue

            val blocking = findSyncBlockingCall(body, blockingHelpers)
            if (blocking != null) {
                val kind = if (isNitroHybrid) "Nitro Hybrid" else "TurboModule"
                reports.add(
                    source.reportAt(
                        blocking,
                        "synchronous $kind method '${fn.name}' blocks the JS thread (${blocking.calleeName()}): move work to an async Promise method",
                    ),
                )
            }
        }
        return reports
    }

    private fun isDirectPromiseAsyncBody(body: KtExpression): Boolean {
        val unwrapped = body.unwrapParens()
        val call = when (unwrapped) {
            is KtDotQualifiedExpression -> unwrapped.selectorExpression as? KtCallExpression
            is KtCallExpression -> unwrapped
            else -> null
        } ?: return false
        return call.calleeName() in setOf("async", "parallel") &&
            call.receiverExpression()?.hasReferenceNamed("Promise") == true
    }

    private fun findSyncBlockingCall(scope: PsiElement, blockingHelpers: Set<String>): KtCallExpression? {
        for (call in scope.descendantsAndSelf<KtCallExpression>()) {
            if (isInsideAsyncDispatchLambda(call, scope)) continue
            val name = call.calleeName()
            if (name in BLOCKING_BRIDGE_CALLS || name in BLOCKING_BRIDGE_TYPES || name in blockingHelpers) {
                return call
            }
        }
        return null
    }

    private fun isInsideAsyncDispatchLambda(call: KtCallExpression, stopAt: PsiElement): Boolean {
        var cur = call.parent
        while (cur != null && cur !== stopAt) {
            if (cur is KtCallExpression) {
                val name = cur.calleeName()
                val recv = cur.receiverExpression()
                if (name in ASYNC_DISPATCH_CALLS && (
                        name == "thread" ||
                            recv?.hasReferenceNamed("Promise") == true ||
                            cur.allArgExpressions().any { it.hasReferenceNamed("IO", "Default", "Unconfined") } ||
                            recv?.descendantsAndSelf<KtNameReferenceExpression>()?.any {
                                val n = it.getReferencedName().lowercase()
                                n.contains("scope") || n.contains("executor")
                            } == true
                        )
                ) {
                    return true
                }
            }
            cur = cur.parent
        }
        return false
    }

    // -------------------------------------------------------------------------
    // 34. native-bridge-activity-leak
    // -------------------------------------------------------------------------

    private val LEAKY_CONTEXT_EXACT = setOf(
        "Activity", "ReactApplicationContext", "ReactContext", "ThemedReactContext", "Context", "View",
    )

    private val LEAKY_TYPE_SUFFIXES = listOf("Activity", "View", "ReactContext", "ReactApplicationContext")

    private fun checkNativeBridgeActivityLeak(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()

        for (prop in source.ktFile.descendants<KtProperty>()) {
            if (prop.isLocal) continue
            val parentObj = prop.enclosingClassOrObject()
            // Ignore anonymous object expressions (`object : Runnable { ... }`), which are instance-scoped, not singletons.
            val isStaticOrSingleton = parentObj == null ||
                (parentObj is KtObjectDeclaration && !parentObj.isObjectLiteral())
            if (!isStaticOrSingleton) continue

            val typeRef = prop.typeReference
            val init = prop.initializer
            if (typeRef?.hasReferenceNamed("WeakReference") == true ||
                init?.hasReferenceNamed("WeakReference", "applicationContext") == true
            ) {
                continue
            }
            if (holdsApplication(source, prop)) continue
            val leakyType = typeRef != null && typeContainsLeakyUiRef(typeRef)
            val leakyInit = init != null && exprAcquiresLeakyUiRef(init)
            if (leakyType || leakyInit) {
                reports.add(
                    source.reportAt(
                        prop,
                        "storing '${typeRef?.text ?: prop.name}' in a companion object, singleton object, or top-level field leaks the Activity/View/ReactApplicationContext: read on demand or wrap in `WeakReference`",
                    ),
                )
            }
        }

        for (bin in source.ktFile.descendants<KtBinaryExpression>()) {
            if (bin.operationReference.text != "=") continue
            val rhs = bin.right ?: continue
            if (rhs.hasReferenceNamed("WeakReference", "applicationContext")) continue
            if (!exprAcquiresLeakyUiRef(rhs)) continue
            val lhs = bin.left?.text?.trim().orEmpty()
            val lhsRef = lhs.substringAfterLast('.')
            val targetProp = source.ktFile.descendants<KtProperty>().firstOrNull { prop ->
                !prop.isLocal && prop.name == lhsRef && (
                    prop.enclosingClassOrObject() == null ||
                        (prop.enclosingClassOrObject() as? KtObjectDeclaration)?.isObjectLiteral() == false
                    )
            }
            if (targetProp != null && targetProp.typeReference?.hasReferenceNamed("WeakReference") != true) {
                reports.add(
                    source.reportAt(
                        bin,
                        "caching '${rhs.text}' in static/singleton field '$lhs' leaks the Activity across lifecycle recreations",
                    ),
                )
            }
        }
        return reports
    }

    /** `appContext = context.applicationContext`, and nothing else but null. Another file can't set a private property. */
    private fun holdsApplication(source: KotlinSource, property: KtProperty): Boolean {
        fun isApplication(value: KtExpression) = (value as? KtQualifiedExpression)?.selectorExpression?.text == "applicationContext"
        val assigned = listOfNotNull(property.initializer?.unwrapParens()) + source.ktFile.descendants<KtBinaryExpression>()
            .filter { it.operationReference.text == "=" && it.left?.text?.substringAfterLast('.') == property.name }
            .mapNotNull { it.right?.unwrapParens() }
        return property.hasModifier(KtTokens.PRIVATE_KEYWORD) && assigned.any(::isApplication) &&
            assigned.all { it.text == "null" || isApplication(it) }
    }

    private fun typeContainsLeakyUiRef(typeRef: PsiElement): Boolean {
        val typeRefs = typeRef.descendantsAndSelf<org.jetbrains.kotlin.psi.KtUserType>()
        return typeRefs.any { ut ->
            val name = ut.referencedName ?: return@any false
            name in LEAKY_CONTEXT_EXACT || LEAKY_TYPE_SUFFIXES.any { name.endsWith(it) }
        }
    }

    private fun exprAcquiresLeakyUiRef(expr: KtExpression): Boolean {
        if (expr.unwrapParens() is org.jetbrains.kotlin.psi.KtStringTemplateExpression) return false
        return expr.descendantsAndSelf<KtNameReferenceExpression>().any { ref ->
            ref.getReferencedName() in setOf("currentActivity", "throwingActivity", "reactApplicationContext", "reactContext")
        }
    }
}
