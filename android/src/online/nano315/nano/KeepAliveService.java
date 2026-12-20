package online.nano315.nano;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

public class KeepAliveService extends Service {
    static final String ACTION_START = "online.nano315.nano.KEEPALIVE_START";
    static final String ACTION_STOP = "online.nano315.nano.KEEPALIVE_STOP";
    private static final int NOTIFICATION_ID = 0x4E414E4F;
    private static volatile KeepAliveService instance;
    private PowerManager.WakeLock wakeLock;
    private final Handler tickHandler = new Handler(Looper.getMainLooper());
    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            try { MainActivity.requestKeepAliveTick(); } catch (Throwable ignored) {}
            try { tickHandler.postDelayed(this, 1500); } catch (Throwable ignored) {}
        }
    };

    private void startTickLoop() {
        try {
            tickHandler.removeCallbacks(tickRunnable);
            tickHandler.postDelayed(tickRunnable, 600);
        } catch (Throwable ignored) {}
    }

    private void stopTickLoop() {
        try { tickHandler.removeCallbacks(tickRunnable); } catch (Throwable ignored) {}
    }

    static void start(Context ctx) {
        try {
            Intent i = new Intent(ctx, KeepAliveService.class);
            i.setAction(ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignored) {
        }
    }

    static void stop(Context ctx) {
        // 不再用 startService(ACTION_STOP) 重新拉起服务：Android 8+ 后台限制下可能抛异常，
        // 也不该为了“停止”再启动一次服务。直接停服务 + 撤掉前台通知。
        KeepAliveService s = instance;
        if (s != null) {
            try {
                s.stopTickLoop();
                s.releaseLock();
                s.stopForegroundCompat();
                s.stopSelf();
            } catch (Exception ignored) {
            }
        }
        try {
            ctx.stopService(new Intent(ctx, KeepAliveService.class));
        } catch (Exception ignored) {
        }
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
        } catch (Exception ignored) {
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // intent == null 表示系统在进程被杀后按 START_STICKY 自动重启了服务。
        // 用户已经关闭保活 / 划掉任务后绝不能再自己复活，否则通知栏的「保活」永远去不掉。
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String action = String.valueOf(intent.getAction());
        if (ACTION_STOP.equals(action)) {
            stopTickLoop();
            releaseLock();
            stopForegroundCompat();
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(NOTIFICATION_ID);
            } catch (Exception ignored) {
            }
            instance = null;
            // 记住“用户主动关掉了保活”：即使此刻 WebView 已不在，下次打开 App 也要清掉网页侧标记，
            // 避免又被自动续上、看起来像“保活去不掉”。
            try {
                getSharedPreferences("nano_native", MODE_PRIVATE).edit()
                        .putBoolean("force_keep_alive_off", true)
                        .putBoolean("keep_alive_on", false).apply();
            } catch (Throwable ignored) {}
            // 用户点通知栏「停止」时，同步关掉网页侧的保活标记和静音音频/媒体会话。
            try { MainActivity.onNativeKeepAliveStopped(); } catch (Throwable ignored) {}
            stopSelf();
            return START_NOT_STICKY;
        }
        instance = this;
        NanoNotifications.ensureChannels(this);
        startForegroundCompat(buildNotification());
        acquireLock();
        startTickLoop();
        // 不返回 START_STICKY：被系统/用户停掉后不要自动复活。
        return START_NOT_STICKY;
    }

    private Notification buildNotification() {
        PendingIntent open = NanoNotifications.openIntent(this, "", 0x4E41);
        Intent stop = new Intent(this, KeepAliveService.class);
        stop.setAction(ACTION_STOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent stopPi = PendingIntent.getService(this, 0x4E42, stop, flags);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, NanoNotifications.CHANNEL_KEEPALIVE);
        } else {
            b = new Notification.Builder(this);
        }
        b.setSmallIcon(NanoNotifications.smallIcon(this))
                .setContentTitle("Nano 正在后台保活")
                .setContentText("定时任务和自动消息会尽量继续运行")
                .setContentIntent(open)
                .setOngoing(true)
                .setShowWhen(false);
        if (Build.VERSION.SDK_INT >= 20) {
            b.addAction(new Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(this, NanoNotifications.smallIcon(this)),
                    "停止", stopPi).build());
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setPriority(Notification.PRIORITY_LOW);
        }
        return b.build();
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            try {
                startForeground(NOTIFICATION_ID, notification);
            } catch (Exception ignored) {
            }
        }
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
        } catch (Exception ignored) {
        }
    }

    private void acquireLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Nano:KeepAlive");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
        } catch (Exception ignored) {
        }
    }

    private void releaseLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
        }
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        stopTickLoop();
        releaseLock();
        try {
            stopForegroundCompat();
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
