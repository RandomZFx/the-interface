package home.theinterface.tablet;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ServerAddressTest {
    @Test
    public void readsWhatPeopleType() {
        assertEquals("http://192.168.1.20:7780", ServerAddress.origin("192.168.1.20"));
        assertEquals("http://192.168.1.20:8000", ServerAddress.origin(" 192.168.1.20:8000 "));
        assertEquals("http://nas.local:7780", ServerAddress.origin("http://NAS.local:7780/panel"));
        assertEquals("https://home.example.com", ServerAddress.origin("https://home.example.com:443/"));
        assertEquals("http://10.0.0.2", ServerAddress.origin("10.0.0.2:80"));
    }

    @Test
    public void refusesWhatIsNotAnAddress() {
        for (String bad : new String[]{"", "  ", "ftp://host", "file:///etc/passwd", "my server", "http://user@host", "host:99999"}) {
            assertNull(bad, ServerAddress.origin(bad));
        }
    }
}
