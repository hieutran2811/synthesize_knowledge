// J41: what java.net.http.HttpClient does by default: connection reuse, pool size, timeouts, redirects.
// Runs unchanged on JDK 11 and 21 against a local com.sun.net.httpserver server, so no network is needed.
// Run it with -Dsun.net.httpserver.nodelay=true: that test server leaves Nagle on by default, and on a kept-alive
// connection Nagle plus delayed ACK adds ~40-50 ms per request, which would be blamed on the client.
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class HttpLab {
    static final Set<Integer> PORTS = ConcurrentHashMap.newKeySet();   // client ports seen = TCP connections opened
    static final AtomicInteger UPGRADE = new AtomicInteger();          // requests that carried "Upgrade: h2c"
    static final AtomicInteger INFLIGHT = new AtomicInteger(), PEAK = new AtomicInteger();

    static void reply(com.sun.net.httpserver.HttpExchange ex, int code, String body) throws IOException {
        byte[] b = body.getBytes();
        ex.sendResponseHeaders(code, b.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(b); }
    }

    public static void main(String[] args) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 200);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/fast", ex -> {
            PORTS.add(ex.getRemoteAddress().getPort());
            String up = ex.getRequestHeaders().getFirst("Upgrade");
            if (up != null && up.contains("h2c")) UPGRADE.incrementAndGet();
            reply(ex, 200, "ok");
        });
        server.createContext("/slow", ex -> {
            PORTS.add(ex.getRemoteAddress().getPort());
            int now = INFLIGHT.incrementAndGet();
            PEAK.accumulateAndGet(now, Math::max);
            try { Thread.sleep(Long.parseLong(ex.getRequestURI().getQuery())); } catch (InterruptedException e) { }
            INFLIGHT.decrementAndGet();
            reply(ex, 200, "slow");
        });
        server.createContext("/moved", ex -> {
            ex.getResponseHeaders().add("Location", "/fast");
            reply(ex, 302, "");
        });
        server.start();
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        System.out.println("java_version=" + System.getProperty("java.version")
                + " server_nodelay=" + System.getProperty("sun.net.httpserver.nodelay", "false"));
        System.out.println("httpclient_autocloseable=" + AutoCloseable.class.isAssignableFrom(HttpClient.class));

        // 1. One shared client, 20 sequential requests.
        HttpClient shared = HttpClient.newHttpClient();
        HttpRequest fast = HttpRequest.newBuilder(URI.create(base + "/fast")).build();
        PORTS.clear(); UPGRADE.set(0);
        long t0 = System.nanoTime();
        HttpResponse<String> first = null;
        StringBuilder perRequest = new StringBuilder();
        for (int i = 0; i < 20; i++) {
            long r0 = System.nanoTime();
            first = shared.send(fast, HttpResponse.BodyHandlers.ofString());
            if (i < 6) perRequest.append(i == 0 ? "" : ",").append((System.nanoTime() - r0) / 1_000_000);
        }
        long sharedMs = (System.nanoTime() - t0) / 1_000_000;
        System.out.println("shared_sequential requests=20 connections=" + PORTS.size() + " ms=" + sharedMs
                + " version=" + first.version() + " h2c_upgrade_requests=" + UPGRADE.get()
                + " default_version=" + shared.version() + " connect_timeout_set=" + shared.connectTimeout().isPresent()
                + " redirect=" + shared.followRedirects() + " first6_ms=" + perRequest);

        // 2. A new client for every request (the common mistake).
        PORTS.clear();
        t0 = System.nanoTime();
        for (int i = 0; i < 20; i++) HttpClient.newHttpClient().send(fast, HttpResponse.BodyHandlers.ofString());
        System.out.println("client_per_request requests=20 connections=" + PORTS.size() + " ms=" + (System.nanoTime() - t0) / 1_000_000);

        // 3. 50 concurrent requests to one host through the shared client: is there a per-host cap?
        PORTS.clear(); PEAK.set(0);
        List<CompletableFuture<HttpResponse<String>>> fs = new ArrayList<>();
        t0 = System.nanoTime();
        for (int i = 0; i < 50; i++)
            fs.add(shared.sendAsync(HttpRequest.newBuilder(URI.create(base + "/slow?300")).build(), HttpResponse.BodyHandlers.ofString()));
        for (CompletableFuture<HttpResponse<String>> f : fs) f.join();
        System.out.println("concurrent_50 connections=" + PORTS.size() + " server_peak_inflight=" + PEAK.get()
                + " ms=" + (System.nanoTime() - t0) / 1_000_000);

        // 4. Redirects are not followed unless asked.
        HttpResponse<String> moved = shared.send(HttpRequest.newBuilder(URI.create(base + "/moved")).build(), HttpResponse.BodyHandlers.ofString());
        HttpClient follow = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();
        HttpResponse<String> followed = follow.send(HttpRequest.newBuilder(URI.create(base + "/moved")).build(), HttpResponse.BodyHandlers.ofString());
        System.out.println("redirect default_status=" + moved.statusCode() + " normal_status=" + followed.statusCode());

        // 5. Read side: a server that answers after 3 s. No request timeout means the caller just waits.
        t0 = System.nanoTime();
        shared.send(HttpRequest.newBuilder(URI.create(base + "/slow?3000")).build(), HttpResponse.BodyHandlers.ofString());
        long noTimeoutMs = (System.nanoTime() - t0) / 1_000_000;
        String withTimeout;
        t0 = System.nanoTime();
        try {
            shared.send(HttpRequest.newBuilder(URI.create(base + "/slow?3000")).timeout(Duration.ofMillis(500)).build(), HttpResponse.BodyHandlers.ofString());
            withTimeout = "no_exception";
        } catch (IOException e) { withTimeout = e.getClass().getSimpleName(); }
        System.out.println("read_timeout none_waited_ms=" + noTimeoutMs + " with_500ms=" + withTimeout
                + " after_ms=" + (System.nanoTime() - t0) / 1_000_000);

        // 6. Connect side: a listener whose accept queue is full. Linux then drops new SYNs, so connect() hangs.
        ServerSocket full = new ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1"));
        List<Socket> fillers = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Socket s = new Socket();
            try { s.connect(new InetSocketAddress("127.0.0.1", full.getLocalPort()), 300); fillers.add(s); } catch (IOException e) { s.close(); }
        }
        URI blackhole = URI.create("http://127.0.0.1:" + full.getLocalPort() + "/");
        String noConnect;
        t0 = System.nanoTime();
        try {
            HttpClient.newHttpClient().sendAsync(HttpRequest.newBuilder(blackhole).build(), HttpResponse.BodyHandlers.ofString()).get(4, TimeUnit.SECONDS);
            noConnect = "completed";
        } catch (java.util.concurrent.TimeoutException e) { noConnect = "still_waiting"; }
        catch (java.util.concurrent.ExecutionException e) { noConnect = e.getCause().getClass().getSimpleName(); }
        long noConnectMs = (System.nanoTime() - t0) / 1_000_000;
        String withConnect;
        t0 = System.nanoTime();
        try {
            HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build().send(HttpRequest.newBuilder(blackhole).build(), HttpResponse.BodyHandlers.ofString());
            withConnect = "completed";
        } catch (IOException e) { withConnect = e.getClass().getSimpleName(); }
        System.out.println("connect_timeout fillers_connected=" + fillers.size() + " none=" + noConnect + " after_ms=" + noConnectMs
                + " with_1s=" + withConnect + " after_ms=" + (System.nanoTime() - t0) / 1_000_000);

        // 6b. Only a request timeout, no connect timeout: does it also bound the connect step?
        String reqOnly;
        t0 = System.nanoTime();
        try {
            HttpClient.newHttpClient().send(HttpRequest.newBuilder(blackhole).timeout(Duration.ofSeconds(1)).build(), HttpResponse.BodyHandlers.ofString());
            reqOnly = "completed";
        } catch (IOException e) { reqOnly = e.getClass().getSimpleName(); }
        System.out.println("request_timeout_on_connect exception=" + reqOnly + " after_ms=" + (System.nanoTime() - t0) / 1_000_000);

        // 7. The legacy API's defaults.
        HttpURLConnection legacy = (HttpURLConnection) new URL(base + "/fast").openConnection();
        System.out.println("httpurlconnection connect_timeout_ms=" + legacy.getConnectTimeout() + " read_timeout_ms=" + legacy.getReadTimeout());
        System.exit(0);
    }
}
