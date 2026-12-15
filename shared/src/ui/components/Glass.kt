package org.unesa.agc.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.blur.HazeBlurStyle
import dev.chrisbanes.haze.blur.HazeColorEffect
import dev.chrisbanes.haze.blur.hazeBlur
import org.unesa.agc.ui.theme.AgcRadius
import org.unesa.agc.ui.theme.AgcSpacing
import org.unesa.agc.ui.theme.AgcThemeColors

@Composable
private fun rememberGlassBlurStyle(blurRadius: Dp): HazeBlurStyle {
    val colors = AgcThemeColors.current
    val dark = colors.groupedBackground.luminance() < 0.5f
    return remember(dark, blurRadius) {
        val tint = if (dark) Color(0xFF121216).copy(alpha = 0.38f) else Color.White.copy(alpha = 0.20f)
        val fallback = if (dark) Color(0xFF1C1C1E).copy(alpha = 0.82f) else Color.White.copy(alpha = 0.82f)
        val saturation = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(1.55f) })
        HazeBlurStyle {
            blurRadius(blurRadius)
            backgroundColor(Color.Transparent)
            colorEffects(
                listOf(
                    HazeColorEffect.colorFilter(saturation),
                    HazeColorEffect.tint(tint),
                )
            )
            fallbackColorEffect(HazeColorEffect.tint(fallback))
            noiseFactor(0f)
        }
    }
}

@Composable
private fun Modifier.glassSurface(shape: Shape, input: HazeInput?, blurRadius: Dp = 28.dp): Modifier {
    val colors = AgcThemeColors.current
    val dark = colors.groupedBackground.luminance() < 0.5f
    val hazeStyle = rememberGlassBlurStyle(blurRadius)
    val rim = Brush.verticalGradient(
        listOf(
            if (dark) Color.White.copy(alpha = 0.24f) else Color.White.copy(alpha = 0.85f),
            if (dark) Color.White.copy(alpha = 0.04f) else Color.Black.copy(alpha = 0.06f),
        )
    )
    val base = this
        .shadow(
            elevation = if (input != null) 16.dp else 12.dp,
            shape = shape,
            ambientColor = colors.glassShadow,
            spotColor = colors.glassShadow,
        )
        .clip(shape)
    return if (input != null) {
        val sheen = Brush.verticalGradient(
            listOf(
                if (dark) Color.White.copy(alpha = 0.08f) else Color.White.copy(alpha = 0.12f),
                Color.Transparent,
            )
        )
        base
            .hazeBlur(input = input, style = hazeStyle)
            .background(sheen)
            .border(1.dp, rim, shape)
    } else {
        val litTop = colors.glassFill.copy(alpha = (colors.glassFill.alpha * 1.15f).coerceAtMost(1f))
        base
            .background(Brush.verticalGradient(listOf(litTop, colors.glassFill)))
            .border(1.dp, rim, shape)
    }
}

@Composable
fun AgcGlassPanel(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(AgcRadius.card.dp),
    input: HazeInput? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(modifier = modifier.glassSurface(shape, input), content = content)
}

@Composable
fun AgcGlassPill(
    input: HazeInput? = null,
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = modifier
            .heightIn(min = 44.dp)
            .glassSurface(RoundedCornerShape(percent = 50), input)
            .padding(horizontal = AgcSpacing.lg.dp, vertical = AgcSpacing.sm.dp),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

@Composable
fun AgcGlassCircle(
    modifier: Modifier = Modifier,
    input: HazeInput? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(
        modifier = modifier
            .size(44.dp)
            .glassSurface(CircleShape, input),
        contentAlignment = Alignment.Center,
        content = content,
    )
}
