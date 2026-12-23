package com.uqrealitylabs.questrelay;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class RelayAddressTest {
    @Test
    public void acceptsLoopbackAndPrivateLanAddresses() {
        assertTrue(RelayAddress.isLocalRelayHost("localhost"));
        assertTrue(RelayAddress.isLocalRelayHost("127.0.0.1"));
        assertTrue(RelayAddress.isLocalRelayHost("10.0.0.5"));
        assertTrue(RelayAddress.isLocalRelayHost("172.16.0.1"));
        assertTrue(RelayAddress.isLocalRelayHost("172.31.255.254"));
        assertTrue(RelayAddress.isLocalRelayHost("192.168.1.20"));
    }

    @Test
    public void rejectsPublicMalformedAndMissingHosts() {
        assertFalse(RelayAddress.isLocalRelayHost(null));
        assertFalse(RelayAddress.isLocalRelayHost(""));
        assertFalse(RelayAddress.isLocalRelayHost("relay.example.com"));
        assertFalse(RelayAddress.isLocalRelayHost("8.8.8.8"));
        assertFalse(RelayAddress.isLocalRelayHost("172.15.0.1"));
        assertFalse(RelayAddress.isLocalRelayHost("172.32.0.1"));
        assertFalse(RelayAddress.isLocalRelayHost("192.169.1.1"));
        assertFalse(RelayAddress.isLocalRelayHost("192.168.1"));
        assertFalse(RelayAddress.isLocalRelayHost("192.168.1.256"));
        assertFalse(RelayAddress.isLocalRelayHost("192.168.1.-1"));
    }
}
