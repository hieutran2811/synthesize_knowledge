package lab;

import com.google.protobuf.ByteString;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.util.JsonFormat;
import io.grpc.Context;
import io.grpc.Deadline;
import io.grpc.Grpc;
import io.grpc.InsecureChannelCredentials;
import io.grpc.InsecureServerCredentials;
import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.stub.StreamObserver;
import lab.proto.Done;
import lab.proto.OrderBroken;
import lab.proto.OrderV1;
import lab.proto.OrderV2;
import lab.proto.Work;
import lab.proto.WorkerGrpc;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** J42: Protobuf compatibility and gRPC defaults (deadline, errors, retry, message size, channel reuse) over real HTTP/2 on localhost. */
public class GrpcLab {
    static final Map<String, AtomicInteger> ATTEMPTS = new ConcurrentHashMap<>();
    static final AtomicInteger FINISHED_AFTER_CANCEL = new AtomicInteger();
    static volatile WorkerGrpc.WorkerBlockingStub backend;

    static class WorkerImpl extends WorkerGrpc.WorkerImplBase {
        @Override
        public void run(Work req, StreamObserver<Done> out) {
            long t0 = System.nanoTime();
            if (req.getCrash()) throw new IllegalStateException("db password=hunter2 rejected"); // must not leak
            if (req.getFailFirst() > 0) {
                int n = ATTEMPTS.computeIfAbsent(req.getKey(), k -> new AtomicInteger()).incrementAndGet();
                if (n <= req.getFailFirst()) { out.onError(Status.UNAVAILABLE.withDescription("try again").asRuntimeException()); return; }
            }
            if (req.getCallBackend()) {   // front calls backend inside the same gRPC Context: the deadline travels with it
                Done d = backend.run(Work.newBuilder().setSleepMs(0).build());
                out.onNext(d); out.onCompleted(); return;
            }
            if (req.getSleepMs() > 0) {
                try { Thread.sleep(req.getSleepMs()); } catch (InterruptedException e) { }
                if (Context.current().isCancelled()) FINISHED_AFTER_CANCEL.incrementAndGet();
            }
            Deadline dl = Context.current().getDeadline();
            Done.Builder b = Done.newBuilder().setServerMs((System.nanoTime() - t0) / 1_000_000)
                    .setDeadlineLeftMs(dl == null ? -1 : dl.timeRemaining(TimeUnit.MILLISECONDS));
            if (req.getReplyBytes() > 0) b.setPayload(ByteString.copyFrom(new byte[req.getReplyBytes()]));
            out.onNext(b.build()); out.onCompleted();
        }
    }

    static String status(Runnable r) {
        try { r.run(); return "OK"; }
        catch (StatusRuntimeException e) {
            String d = e.getStatus().getDescription();
            if (d == null) return e.getStatus().getCode().toString();
            int cut = d.indexOf(". ");                       // keep the first sentence, not the transport details
            return e.getStatus().getCode() + " desc=" + (cut > 0 ? d.substring(0, cut) : d).replace(' ', '_');
        }
    }

    public static void main(String[] args) throws Exception {
        wire();

        Server server = Grpc.newServerBuilderForPort(0, InsecureServerCredentials.create()).addService(new WorkerImpl()).build().start();
        String target = "localhost:" + server.getPort();
        ManagedChannel ch = Grpc.newChannelBuilder(target, InsecureChannelCredentials.create()).build();
        backend = WorkerGrpc.newBlockingStub(ch);
        WorkerGrpc.WorkerBlockingStub stub = WorkerGrpc.newBlockingStub(ch);
        stub.run(Work.getDefaultInstance()); // warm up the connection

        // Deadline: none by default, so a slow server holds the caller for as long as it likes.
        long t0 = System.nanoTime();
        stub.run(Work.newBuilder().setSleepMs(2000).build());
        long noDeadline = (System.nanoTime() - t0) / 1_000_000;
        t0 = System.nanoTime();
        String withDeadline = status(() -> stub.withDeadlineAfter(300, TimeUnit.MILLISECONDS).run(Work.newBuilder().setSleepMs(2000).build()));
        long withDeadlineMs = (System.nanoTime() - t0) / 1_000_000;
        Thread.sleep(2200); // let the server finish the abandoned call
        System.out.println("deadline none_waited_ms=" + noDeadline + " with_300ms=" + withDeadline + " after_ms=" + withDeadlineMs
                + " server_finished_work_after_cancel=" + FINISHED_AFTER_CANCEL.get());

        Done viaFront = stub.withDeadlineAfter(1000, TimeUnit.MILLISECONDS).run(Work.newBuilder().setCallBackend(true).build());
        Done noFront = stub.run(Work.newBuilder().setCallBackend(true).build());
        System.out.println("deadline_propagation front_deadline_ms=1000 backend_saw_left_ms=" + viaFront.getDeadlineLeftMs()
                + " without_deadline_backend_saw=" + noFront.getDeadlineLeftMs());

        // Errors: an uncaught exception reaches the client as UNKNOWN, without its message.
        System.out.println("errors uncaught=" + status(() -> stub.run(Work.newBuilder().setCrash(true).build()))
                + " explicit=" + status(() -> stub.run(Work.newBuilder().setFailFirst(1).setKey("e1").build())));

        // Retry: no policy means the first UNAVAILABLE goes straight to the caller.
        String noPolicy = status(() -> stub.run(Work.newBuilder().setFailFirst(2).setKey("r1").build()));
        Map<String, Object> retryPolicy = Map.of("maxAttempts", 3.0, "initialBackoff", "0.05s", "maxBackoff", "0.2s",
                "backoffMultiplier", 2.0, "retryableStatusCodes", List.of("UNAVAILABLE"));
        Map<String, Object> config = Map.of("methodConfig", List.of(Map.of(
                "name", List.of(Map.of("service", "lab.Worker")), "retryPolicy", retryPolicy)));
        ManagedChannel retrying = Grpc.newChannelBuilder(target, InsecureChannelCredentials.create())
                .defaultServiceConfig(config).enableRetry().build();
        String withPolicy = status(() -> WorkerGrpc.newBlockingStub(retrying).run(Work.newBuilder().setFailFirst(2).setKey("r2").build()));
        System.out.println("retry no_policy=" + noPolicy + " server_attempts=" + ATTEMPTS.get("r1").get()
                + " with_policy=" + withPolicy + " server_attempts=" + ATTEMPTS.get("r2").get());

        // Message size: 4 MiB inbound limit by default.
        System.out.println("max_message reply_3MiB=" + status(() -> stub.run(Work.newBuilder().setReplyBytes(3 << 20).build()))
                + " reply_5MiB=" + status(() -> stub.run(Work.newBuilder().setReplyBytes(5 << 20).build()))
                + " reply_5MiB_raised=" + status(() -> stub.withMaxInboundMessageSize(8 << 20).run(Work.newBuilder().setReplyBytes(5 << 20).build())));

        // Channel reuse: one channel for all calls vs a new channel (new TCP + HTTP/2 handshake) per call.
        for (int i = 0; i < 50; i++) stub.run(Work.getDefaultInstance());
        t0 = System.nanoTime();
        for (int i = 0; i < 200; i++) stub.run(Work.getDefaultInstance());
        double sharedUs = (System.nanoTime() - t0) / 200 / 1000.0;
        t0 = System.nanoTime();
        for (int i = 0; i < 200; i++) {
            ManagedChannel c = Grpc.newChannelBuilder(target, InsecureChannelCredentials.create()).build();
            WorkerGrpc.newBlockingStub(c).run(Work.getDefaultInstance());
            c.shutdownNow().awaitTermination(1, TimeUnit.SECONDS);
        }
        double perCallUs = (System.nanoTime() - t0) / 200 / 1000.0;
        System.out.printf("channel shared_us_per_call=%.0f new_channel_us_per_call=%.0f%n", sharedUs, perCallUs);

        retrying.shutdownNow(); ch.shutdownNow(); server.shutdownNow();
        System.exit(0);
    }

    static void wire() throws InvalidProtocolBufferException {
        OrderV2 v2 = OrderV2.newBuilder().setId(42).setNote("gift").setQty(5).setCoupon("SALE").build();
        byte[] bytes = v2.toByteArray();
        OrderV1 old = OrderV1.parseFrom(bytes);                 // an old service reads it
        OrderV2 back = OrderV2.parseFrom(old.toByteArray());    // ...and forwards it
        System.out.println("unknown_fields v2_bytes=" + bytes.length + " v1_sees_id=" + old.getId()
                + " v1_unknown_field_count=" + old.getUnknownFields().asMap().size()
                + " after_v1_roundtrip_qty=" + back.getQty() + " coupon=" + back.getCoupon());

        OrderV2 zero = OrderV2.newBuilder().setId(42).setQty(0).build();
        OrderV2 unset = OrderV2.newBuilder().setId(42).build();
        OrderV2 emptyCoupon = OrderV2.newBuilder().setId(42).setCoupon("").build();
        System.out.println("presence qty0_bytes=" + zero.getSerializedSize() + " qty_unset_bytes=" + unset.getSerializedSize()
                + " equal=" + zero.equals(unset) + " coupon_unset_has=" + unset.hasCoupon() + " coupon_empty_has=" + emptyCoupon.hasCoupon());

        OrderBroken broken = OrderBroken.parseFrom(OrderV1.newBuilder().setId(42).setNote("gift").build().toByteArray());
        System.out.println("reused_number broken_id='" + broken.getId() + "' note=" + broken.getNote()
                + " unknown_field_count=" + broken.getUnknownFields().asMap().size());

        String json = JsonFormat.printer().omittingInsignificantWhitespace().print(OrderV2.newBuilder().setId(9007199254740993L).setQty(0).build());
        System.out.println("json_mapping " + json + " protobuf_bytes=" + OrderV2.newBuilder().setId(9007199254740993L).build().getSerializedSize()
                + " json_bytes=" + json.length());
    }
}
