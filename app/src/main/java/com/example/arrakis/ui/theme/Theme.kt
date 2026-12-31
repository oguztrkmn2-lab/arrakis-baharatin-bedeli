package com.example.arrakis.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val ArrakisObsidian = Color(0xFF0F0B08)
private val ArrakisBasalt = Color(0xFF1A120C)
private val ArrakisSandGold = Color(0xFFE6B873)
private val ArrakisDeepBrown = Color(0xFF160D06)
private val ArrakisSpiceOrange = Color(0xFFFF7B24)
private val ArrakisWaterBlue = Color(0xFF58A6FF)
private val ArrakisTextMain = Color(0xFFF3E8D8)
private val ArrakisTextMuted = Color(0xFFB69F83)
private val ArrakisDangerRed = Color(0xFFD94141)

private val ArrakisDarkColorScheme = darkColorScheme(
    primary = ArrakisSandGold,
    onPrimary = ArrakisDeepBrown,
    secondary = ArrakisSpiceOrange,
    onSecondary = ArrakisDeepBrown,
    tertiary = ArrakisWaterBlue,
    onTertiary = ArrakisObsidian,
    background = ArrakisObsidian,
    onBackground = ArrakisTextMain,
    surface = ArrakisBasalt,
    onSurface = ArrakisTextMain,
    surfaceVariant = Color(0xFF241911),
    onSurfaceVariant = ArrakisTextMuted,
    error = ArrakisDangerRed,
    onError = ArrakisTextMain
)

@Composable
fun ArrakisTheme(
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = ArrakisDarkColorScheme,
        content = content
    )
}
