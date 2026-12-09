# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

# Preserve source file names and line numbers for Play Console crash deobfuscation via mapping.txt
-keepattributes SourceFile,LineNumberTable

# react-native-webview: preserve JavascriptInterface bridge metadata
# (Consumer rules for Razorpay Checkout are bundled in com.razorpay:standard-core)
-keepattributes JavascriptInterface

# react-native-device-info: accessed via Class.forName / getMethod reflection
-keep class com.android.installreferrer.api.** { *; }
-keepclassmembers class com.google.android.gms.common.GoogleApiAvailability {
    public static com.google.android.gms.common.GoogleApiAvailability getInstance();
    public int isGooglePlayServicesAvailable(android.content.Context);
}
