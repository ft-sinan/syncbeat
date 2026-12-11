package app.syncbeat.speaker;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;

/**
 * Peer discovery with Android's NSD (Bonjour on the LAN). One phone hosts and
 * advertises `_syncbeat._tcp`; the others browse for it and join by name — no
 * one ever types an IP address.
 */
class Nsd {

    private static final String TAG = "SyncBeat";
    private static final String TYPE = "_syncbeat._tcp";

    static class Peer {
        String name;
        String host;
        int port;
    }

    interface PeerListener {
        void onPeers(List<Peer> peers);
    }

    private final NsdManager manager;
    private final List<Peer> peers = new ArrayList<>();
    private NsdManager.RegistrationListener registration;
    private NsdManager.DiscoveryListener discovery;
    private PeerListener listener;
    private boolean discovering;
    private boolean resolving;

    Nsd(Context context) {
        manager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
    }

    List<Peer> peers() {
        synchronized (peers) {
            return new ArrayList<>(peers);
        }
    }

    /* ------------------------------------------------------------- hosting */

    void register(String serviceName, int port) {
        unregister();
        if (manager == null) {
            return;
        }
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(serviceName);
        info.setServiceType(TYPE);
        info.setPort(port);

        registration = new NsdManager.RegistrationListener() {
            @Override
            public void onServiceRegistered(NsdServiceInfo serviceInfo) {
                Log.i(TAG, "advertising " + serviceInfo.getServiceName());
            }

            @Override
            public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {
                Log.w(TAG, "could not advertise the group (error " + errorCode + ")");
            }

            @Override
            public void onServiceUnregistered(NsdServiceInfo serviceInfo) {
            }

            @Override
            public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {
            }
        };

        try {
            manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, registration);
        } catch (Throwable error) {
            Log.w(TAG, "registerService failed", error);
        }
    }

    void unregister() {
        if (registration == null || manager == null) {
            return;
        }
        try {
            manager.unregisterService(registration);
        } catch (Throwable ignored) {
            // already gone
        }
        registration = null;
    }

    /* ------------------------------------------------------------ browsing */

    void discover(PeerListener newListener) {
        this.listener = newListener;
        if (discovering || manager == null) {
            return;
        }

        discovery = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String serviceType) {
                Log.i(TAG, "looking for groups");
            }

            @Override
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (serviceInfo.getServiceType() == null
                        || !serviceInfo.getServiceType().contains(TYPE)) {
                    return;
                }
                resolve(serviceInfo);
            }

            @Override
            public void onServiceLost(NsdServiceInfo serviceInfo) {
                synchronized (peers) {
                    Peer doomed = null;
                    for (Peer peer : peers) {
                        if (peer.name != null && peer.name.equals(serviceInfo.getServiceName())) {
                            doomed = peer;
                            break;
                        }
                    }
                    if (doomed != null) {
                        peers.remove(doomed);
                    }
                }
                publish();
            }

            @Override
            public void onDiscoveryStopped(String serviceType) {
            }

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                Log.w(TAG, "discovery failed (error " + errorCode + ")");
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {
            }
        };

        try {
            manager.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
            discovering = true;
        } catch (Throwable error) {
            Log.w(TAG, "discoverServices failed", error);
        }
    }

    /** NSD allows one resolve at a time, so resolves are serialised. */
    private void resolve(final NsdServiceInfo info) {
        if (manager == null || resolving) {
            return;
        }
        resolving = true;
        try {
            manager.resolveService(info, new NsdManager.ResolveListener() {
                @Override
                public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {
                    resolving = false;
                }

                @Override
                public void onServiceResolved(NsdServiceInfo serviceInfo) {
                    resolving = false;
                    if (serviceInfo.getHost() == null) {
                        return;
                    }
                    Peer peer = new Peer();
                    peer.name = serviceInfo.getServiceName();
                    peer.host = serviceInfo.getHost().getHostAddress();
                    peer.port = serviceInfo.getPort();

                    synchronized (peers) {
                        boolean replaced = false;
                        for (int i = 0; i < peers.size(); i += 1) {
                            if (peers.get(i).name != null && peers.get(i).name.equals(peer.name)) {
                                peers.set(i, peer);
                                replaced = true;
                                break;
                            }
                        }
                        if (!replaced) {
                            peers.add(peer);
                        }
                    }
                    publish();
                }
            });
        } catch (Throwable error) {
            resolving = false;
            Log.w(TAG, "resolveService failed", error);
        }
    }

    void stopDiscovery() {
        if (discovery == null || manager == null) {
            return;
        }
        try {
            manager.stopServiceDiscovery(discovery);
        } catch (Throwable ignored) {
            // already stopped
        }
        discovery = null;
        discovering = false;
    }

    void release() {
        stopDiscovery();
        unregister();
    }

    private void publish() {
        PeerListener target = listener;
        if (target != null) {
            target.onPeers(peers());
        }
    }
}
