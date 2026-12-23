package com.uqrealitylabs.questrelay;

final class RelayAddress {
    private RelayAddress() { }

    static boolean isLocalRelayHost(String host) {
        if (host == null) return false;
        if ("localhost".equals(host) || "127.0.0.1".equals(host)) return true;
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int index = 0; index < 4; index++) {
            if (parts[index].isEmpty() || parts[index].length() > 3) return false;
            for (int position = 0; position < parts[index].length(); position++) {
                char digit = parts[index].charAt(position);
                if (digit < '0' || digit > '9') return false;
            }
            octets[index] = Integer.parseInt(parts[index]);
            if (octets[index] > 255) return false;
        }
        return octets[0] == 10
                || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
                || (octets[0] == 192 && octets[1] == 168);
    }
}
