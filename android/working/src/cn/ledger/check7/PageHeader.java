package cn.ledger.check7;

import android.net.Uri;
import android.view.View;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** Align native buttons to reserved spaces in the page. The port accepts layout only. */
final class PageHeader extends FrameLayout {
    private final WebView page;
    private final View refresh;
    private final boolean pinned;
    private WebMessagePort port;
    private int top;

    PageHeader(WebView page, View refresh, boolean pinned) {
        super(page.getContext());
        this.page = page;
        this.refresh = refresh;
        this.pinned = pinned;
        addView(page, new LayoutParams(-1, -1));
        refresh.setVisibility(INVISIBLE);
        addView(refresh, new LayoutParams(dp(44), dp(44)));
        if (!pinned) page.setOnScrollChangeListener((v,x,y,oldX,oldY) -> refresh.setY(top - y));
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    void reset() {
        if (port != null) port.close();
        port = null;
        visible(false);
    }

    void connect(String origin) {
        reset();
        WebMessagePort[] pair = page.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (pair[0] == port) place(message.getData());
            }
        });
        page.postWebMessage(new WebMessage("ledger-header", new WebMessagePort[]{pair[1]}), Uri.parse(origin));
    }

    private void visible(boolean show) {
        refresh.setVisibility(show ? VISIBLE : INVISIBLE);
    }

    private void place(String data) {
        if (data == null || !data.matches("[0-9]{1,5},[0-9]{1,5},[0-9]{1,3}")) {
            visible(false);
            return;
        }
        String[] parts = data.split(",");
        int width = Integer.parseInt(parts[0]);
        int x = Integer.parseInt(parts[1]);
        int y = Integer.parseInt(parts[2]);
        // Ignore stale frames while the screen rotates. Keep controls in the header.
        if (width == 0 || Math.abs(dp(width) - getWidth()) > dp(2) || x + 44 > width + 1 || y > 120) {
            visible(false);
            return;
        }
        float scale = (float)getWidth() / width;
        top = Math.round(y * scale);
        refresh.setX(Math.round(x * scale));
        refresh.setY(pinned ? top : top - page.getScrollY());
        visible(true);
    }
}
