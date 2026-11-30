package expo.modules.ahmatdawidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// 홈 화면 출발 위젯 — "08:15 출발 / 우산 · 노트북 외 1개" 두 줄 + [떠나기] + 안 챙긴 물건 줄(최대 3개, [챙김]).
// 물건 줄의 [챙김]은 앱을 열지 않고 WidgetCheckReceiver가 받는다 (C3).
// 표시 내용은 JS의 buildDepartureSnapshot이 정하고, 여기서는 그리기만 한다.
//
// [떠나기]는 앱을 ahmatda://leave?n=… 로 연다 (JS가 앱의 [떠나기]와 같은 흐름을 돈다).
//   - n은 위젯이 발급한 임의값이고 이 앱의 SharedPreferences에만 있다. JS는 consumeLeaveNonce로
//     "지금 발급된 값과 같은지"를 확인하고 한 번 쓰면 버린다. 그래서
//       · 다른 앱이 MainActivity(exported)에 같은 모양의 링크를 보내도 n을 알 수 없어 통하지 않고
//       · 최근 앱 목록에서 다시 열 때 OS가 되돌려주는 예전 인텐트의 n은 이미 쓴 값이라 무시된다.
//   - 시스템이 주기 갱신(30분)으로 그 사이 다시 그려도 바로 전 값 하나는 받아준다 (탭과 갱신이 겹친 경우).
class DepartureWidgetProvider : AppWidgetProvider() {

  // 버스 줄이 낡는 시각의 알람 — [떠나기] 발급값은 그대로 두고 다시 그린다
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == ACTION_TRANSIT_EXPIRED) {
      redrawKeepingNonce(context)
      return
    }
    super.onReceive(context, intent)
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    // 일부 위젯만 갱신하라고 와도 전부 다시 그린다 — 발급값이 바뀌면 모든 위젯의 [떠나기]가 같은 값을 가져야 한다.
    updateAll(context)
  }

  companion object {
    const val PREFS = "ahmatda_widget"
    const val KEY_SNAPSHOT = "departure_snapshot"
    // 버스 한 줄 {title, countdownTo, expiresAt} — JS TransitStatusService가 쓴다 (출발 요약과 따로 갱신된다)
    const val KEY_TRANSIT = "transit_status"
    const val ACTION_TRANSIT_EXPIRED = "expo.modules.ahmatdawidget.TRANSIT_EXPIRED"
    const val LEAVE_LINK = "ahmatda://leave"
    private const val KEY_LEAVE_NONCE = "leave_nonce"
    private const val KEY_LEAVE_NONCE_PREV = "leave_nonce_prev"
    private val random = java.security.SecureRandom()
    // 물건 줄 (줄, 이름, [챙김]) — 레이아웃의 최대 3줄
    private val ITEM_ROWS = listOf(
      Triple(R.id.widget_item_row_0, R.id.widget_item_label_0, R.id.widget_item_check_0),
      Triple(R.id.widget_item_row_1, R.id.widget_item_label_1, R.id.widget_item_check_1),
      Triple(R.id.widget_item_row_2, R.id.widget_item_label_2, R.id.widget_item_check_2),
    )

    fun updateAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, DepartureWidgetProvider::class.java))
      renderAll(context, manager, ids)
    }

    private fun renderAll(context: Context, manager: AppWidgetManager, ids: IntArray) {
      if (ids.isEmpty()) return
      val nonce = issueNonce(context)
      ids.forEach { render(context, manager, it, nonce) }
    }

    // 버스 줄을 쓰고 다시 그린다. 정보가 낡는 시각(expiresAt)에 한 번 더 그려 줄을 내린다 —
    // 앱이 꺼져 있어도 지난 버스가 위젯에 남지 않게. 정확할 필요는 없어 inexact 알람을 쓴다(권한 불필요).
    fun setTransit(context: Context, json: String?) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      if (json.isNullOrEmpty()) prefs.edit().remove(KEY_TRANSIT).apply()
      else prefs.edit().putString(KEY_TRANSIT, json).apply()
      // 버스 줄은 1분마다 바뀔 수 있다 — 그때마다 [떠나기] 발급값을 새로 내면 그 사이 누른 탭이 거절된다
      redrawKeepingNonce(context)

      val expiresAt = json?.let { runCatching { JSONObject(it).optLong("expiresAt") }.getOrNull() } ?: 0L
      val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      val refresh = Intent(context, DepartureWidgetProvider::class.java).apply { action = ACTION_TRANSIT_EXPIRED }
      val pending = PendingIntent.getBroadcast(context, 200, refresh, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      if (expiresAt > System.currentTimeMillis()) alarms.set(AlarmManager.RTC, expiresAt + 1000, pending)
      else alarms.cancel(pending)
    }

    // 지금 발급값으로 다시 그린다 (없으면 그때만 새로 발급)
    private fun redrawKeepingNonce(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, DepartureWidgetProvider::class.java))
      if (ids.isEmpty()) return
      val current = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LEAVE_NONCE, null)
      val nonce = current ?: issueNonce(context)
      ids.forEach { render(context, manager, it, nonce) }
    }

    // 빠른 설정 타일 [떠나기] (LeaveTileService) — 위젯과 같은 발급값으로 링크를 만든다.
    // 새 값을 발급하고 위젯도 그 값으로 다시 그린다 (위젯이 없어도 발급은 한다).
    fun leaveIntent(context: Context): Intent? {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      val nonce = issueNonce(context)
      val manager = AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(ComponentName(context, DepartureWidgetProvider::class.java))
        .forEach { render(context, manager, it, nonce) }
      return leaveViewIntent(launch, nonce)
    }

    private fun leaveViewIntent(launch: Intent, nonce: String): Intent =
      Intent(Intent.ACTION_VIEW, Uri.parse("$LEAVE_LINK?n=$nonce")).apply {
        component = launch.component
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }

    // 새 값을 발급하고, 지금 값은 "바로 전 값"으로 한 칸 민다.
    @Synchronized
    private fun issueNonce(context: Context): String {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val next = java.lang.Long.toHexString(random.nextLong())
      prefs.edit()
        .putString(KEY_LEAVE_NONCE_PREV, prefs.getString(KEY_LEAVE_NONCE, null))
        .putString(KEY_LEAVE_NONCE, next)
        .commit()
      return next
    }

    // 위젯이 발급한 값(지금 또는 바로 전)이면 true — 쓰고 나면 둘 다 버리고 새로 그린다(다음 탭은 새 값).
    @Synchronized
    fun consumeLeaveNonce(context: Context, nonce: String): Boolean {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val valid = nonce.isNotEmpty() &&
        (nonce == prefs.getString(KEY_LEAVE_NONCE, null) || nonce == prefs.getString(KEY_LEAVE_NONCE_PREV, null))
      if (!valid) return false
      prefs.edit().remove(KEY_LEAVE_NONCE).remove(KEY_LEAVE_NONCE_PREV).commit()
      updateAll(context)
      return true
    }

    // 버스 줄 — 낡았으면(expiresAt 지남) 숨긴다. 남은 시간은 Chronometer가 센다 (기준은 부팅 후 경과 시간).
    private fun renderTransit(context: Context, views: RemoteViews) {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_TRANSIT, null)
      val transit = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
      val now = System.currentTimeMillis()
      if (transit == null || transit.optLong("expiresAt") <= now) {
        views.setViewVisibility(R.id.widget_bus_row, android.view.View.GONE)
        return
      }
      views.setViewVisibility(R.id.widget_bus_row, android.view.View.VISIBLE)
      views.setTextViewText(R.id.widget_bus_text, transit.optString("title"))
      val countdownTo = transit.optLong("countdownTo", 0L)
      if (countdownTo > now && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        views.setViewVisibility(R.id.widget_bus_timer, android.view.View.VISIBLE)
        views.setChronometer(R.id.widget_bus_timer, SystemClock.elapsedRealtime() + (countdownTo - now), null, true)
        views.setChronometerCountDown(R.id.widget_bus_timer, true)
      } else {
        views.setViewVisibility(R.id.widget_bus_timer, android.view.View.GONE)
      }
    }

    private fun render(context: Context, manager: AppWidgetManager, id: Int, nonce: String) {
      val views = RemoteViews(context.packageName, R.layout.ahmatda_departure_widget)

      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SNAPSHOT, null)
      val snapshot = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
      val today = SimpleDateFormat("yyyy-MM-dd", Locale.KOREA).format(Date())

      // 어제 요약을 오늘 것처럼 보여주면 안 된다 — 앱을 열어야 오늘 체크리스트가 만들어진다.
      val fresh = snapshot != null && snapshot.optString("date") == today
      if (!fresh) {
        views.setTextViewText(R.id.widget_title, context.getString(R.string.ahmatda_widget_label))
        views.setTextViewText(R.id.widget_detail, context.getString(R.string.ahmatda_widget_stale))
      } else {
        views.setTextViewText(R.id.widget_title, snapshot!!.optString("title"))
        views.setTextViewText(R.id.widget_detail, snapshot.optString("detail"))
      }

      renderTransit(context, views)

      // 물건 줄 — 오늘 요약일 때만. 없는 줄은 숨긴다.
      val checkable = if (fresh) snapshot!!.optJSONArray("checkable") else null
      ITEM_ROWS.forEachIndexed { i, (row, label, check) ->
        val item = checkable?.optString(i)?.takeIf { it.isNotEmpty() && i < checkable.length() }
        if (item == null) {
          views.setViewVisibility(row, android.view.View.GONE)
        } else {
          views.setViewVisibility(row, android.view.View.VISIBLE)
          views.setTextViewText(label, item)
          views.setContentDescription(check, context.getString(R.string.ahmatda_widget_check_desc, item))
          val tap = Intent(context, WidgetCheckReceiver::class.java).apply {
            action = WidgetCheckReceiver.ACTION_CHECK
            putExtra(WidgetCheckReceiver.EXTRA_LABEL, item)
            putExtra(WidgetCheckReceiver.EXTRA_DATE, today)
          }
          // 줄마다 requestCode를 달리해야 PendingIntent가 서로 덮어쓰지 않는다
          views.setOnClickPendingIntent(
            check,
            PendingIntent.getBroadcast(context, 100 + i, tap, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
          )
        }
      }

      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (launch != null) {
        // 탭하면 앱 열기
        views.setOnClickPendingIntent(
          R.id.widget_root,
          PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        )

        // [떠나기] — 런처 인텐트를 복사하지 않고 VIEW 인텐트를 새로 만든다 (LAUNCHER 카테고리가 섞이면
        // 일부 런처가 "앞으로 가져오기"로만 처리해 onNewIntent가 안 올 수 있다). requestCode로 열기와 구분.
        val leave = leaveViewIntent(launch, nonce)
        views.setOnClickPendingIntent(
          R.id.widget_leave,
          PendingIntent.getActivity(context, 1, leave, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        )
      }

      manager.updateAppWidget(id, views)
    }
  }
}
