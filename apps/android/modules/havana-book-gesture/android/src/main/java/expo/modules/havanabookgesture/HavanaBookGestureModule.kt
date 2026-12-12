package expo.modules.havanabookgesture

import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs

// The native ScrollView owns vertical scrolling; the existing WebView owns
// horizontal PageFlip. Decide on the UI thread before the parent intercepts.
class FamilyBookGestureView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private enum class Axis { IDLE, PENDING, HORIZONTAL, VERTICAL }
  private var axis = Axis.IDLE
  private var startX = 0f
  private var startY = 0f
  private val threshold = (ViewConfiguration.get(context).scaledTouchSlop * 0.65f).coerceAtLeast(2f)

  private fun releaseGesture() {
    axis = Axis.IDLE
    super.requestDisallowInterceptTouchEvent(false)
  }

  override fun requestDisallowInterceptTouchEvent(disallowIntercept: Boolean) {
    // Chromium may request interception itself; keep the chosen owner stable.
    when (axis) {
      Axis.PENDING, Axis.HORIZONTAL -> super.requestDisallowInterceptTouchEvent(true)
      Axis.VERTICAL -> super.requestDisallowInterceptTouchEvent(false)
      Axis.IDLE -> super.requestDisallowInterceptTouchEvent(disallowIntercept)
    }
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        startX = event.rawX
        startY = event.rawY
        axis = Axis.PENDING
        super.requestDisallowInterceptTouchEvent(true)
      }
      MotionEvent.ACTION_MOVE -> if (axis == Axis.PENDING) {
        val dx = abs(event.rawX - startX)
        val dy = abs(event.rawY - startY)
        if (dx >= threshold && dx > dy * 1.15f) {
          axis = Axis.HORIZONTAL
          super.requestDisallowInterceptTouchEvent(true)
        } else if (dy >= threshold && dy >= dx) {
          axis = Axis.VERTICAL
          super.requestDisallowInterceptTouchEvent(false)
        }
      }
      MotionEvent.ACTION_POINTER_DOWN -> if (axis == Axis.PENDING) {
        axis = Axis.HORIZONTAL
        super.requestDisallowInterceptTouchEvent(true)
      }
    }
    val handled = super.dispatchTouchEvent(event)
    if (event.actionMasked == MotionEvent.ACTION_UP ||
        event.actionMasked == MotionEvent.ACTION_CANCEL ||
        (event.actionMasked == MotionEvent.ACTION_DOWN && !handled)) releaseGesture()
    return handled
  }

  override fun onDetachedFromWindow() {
    releaseGesture()
    super.onDetachedFromWindow()
  }
}

class HavanaBookGestureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HavanaBookGesture")
    View(FamilyBookGestureView::class) {
      GroupView<FamilyBookGestureView> {
        AddChildView { parent, child: View, index -> parent.addView(child, index) }
        GetChildCount { parent -> parent.childCount }
        GetChildViewAt { parent, index -> parent.getChildAt(index) }
        RemoveChildView { parent, child: View -> parent.removeView(child) }
        RemoveChildViewAt { parent, index -> parent.removeViewAt(index) }
      }
    }
  }
}
