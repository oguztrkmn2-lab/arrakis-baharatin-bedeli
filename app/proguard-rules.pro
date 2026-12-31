# ProGuard rules for Arrakis Android host
-keepclassmembers class com.example.arrakis.** {
    @android.webkit.JavascriptInterface <methods>;
}
