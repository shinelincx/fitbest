package com.fitbest.www

import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.*

class FitBestGooglePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext) = listOf<NativeModule>(FitBestGoogle(context))
  override fun createViewManagers(context: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

class FitBestGoogle(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  override fun getName() = "FitBestGoogle"

  @ReactMethod
  fun signIn(clientId: String, nonce: String, promise: Promise) {
    scope.launch {
      val activity = context.currentActivity
      if (activity == null || nonce.isBlank()) {
        promise.reject("NOT_READY", "Sign-in unavailable")
        return@launch
      }
      try {
        val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = CredentialManager.create(activity).getCredential(activity, request).credential
        require(credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        promise.resolve(GoogleIdTokenCredential.createFrom(credential.data).idToken)
      } catch (_: GetCredentialCancellationException) {
        promise.reject("ERR_REQUEST_CANCELED", "Cancelled")
      } catch (_: NoCredentialException) {
        promise.reject("NO_CREDENTIAL", "No Google credential")
      } catch (e: Exception) {
        promise.reject(if (e.message?.contains("28444") == true || e.message?.contains("DEVELOPER_ERROR") == true) "DEVELOPER_ERROR" else "GOOGLE_FAILED", "Google sign-in failed")
      }
    }
  }

  override fun invalidate() {
    scope.cancel()
    super.invalidate()
  }
}
