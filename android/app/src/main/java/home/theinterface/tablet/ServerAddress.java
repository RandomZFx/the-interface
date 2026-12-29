package home.theinterface.tablet;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** The server address as a person types it, turned into an origin such as http://192.168.4.2:7780. */
final class ServerAddress {
    static final int DEFAULT_PORT = 7780;

    /** Null when it is not an address. Anything after the host and port (/panel) is dropped. */
    static String origin(String typed) {
        String text = typed == null ? "" : typed.trim();
        if (text.isEmpty()) return null;
        if (!text.contains("://")) text = "http://" + text;
        try {
            URI uri = new URI(text).parseServerAuthority();
            String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost();
            int port = uri.getPort();
            if (host == null || uri.getUserInfo() != null || port == 0 || port > 65535) return null;
            boolean secure = scheme.equals("https");
            if (!secure && !scheme.equals("http")) return null;
            // A bare http address means The Interface's own port; https means a proxy on 443.
            if (port == -1 && !secure) port = DEFAULT_PORT;
            // Browsers leave the default port out of Origin, and the helper compares the two.
            if (port == (secure ? 443 : 80)) port = -1;
            return scheme + "://" + host.toLowerCase(Locale.ROOT) + (port == -1 ? "" : ":" + port);
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
