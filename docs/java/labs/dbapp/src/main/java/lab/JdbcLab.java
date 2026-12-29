package lab;

import com.zaxxer.hikari.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/** J11: insert strategies, and a connection pool as the real limit once threads are virtual. */
public class JdbcLab {
    static final int ROWS = 10_000;

    static long insert(String mode, String extra) throws Exception {
        try (Connection c = Db.open("LabJava", extra)) {
            Db.exec(c, "TRUNCATE TABLE dbo.Events");
            String sql = "INSERT INTO dbo.Events(Id, Tenant, Payload) VALUES (?, ?, ?)";
            long t0 = System.nanoTime();
            switch (mode) {
                case "autocommit_row_by_row" -> {
                    try (PreparedStatement ps = c.prepareStatement(sql)) {
                        for (int i = 0; i < ROWS; i++) { bind(ps, i); ps.executeUpdate(); }
                    }
                }
                case "one_transaction_row_by_row" -> {
                    c.setAutoCommit(false);
                    try (PreparedStatement ps = c.prepareStatement(sql)) {
                        for (int i = 0; i < ROWS; i++) { bind(ps, i); ps.executeUpdate(); }
                    }
                    c.commit();
                }
                case "batch_1000", "bulkcopy_batch_1000" -> {
                    c.setAutoCommit(false);
                    try (PreparedStatement ps = c.prepareStatement(sql)) {
                        for (int i = 0; i < ROWS; i++) { bind(ps, i); ps.addBatch(); if ((i + 1) % 1000 == 0) ps.executeBatch(); }
                    }
                    c.commit();
                }
            }
            long ms = (System.nanoTime() - t0) / 1_000_000;
            long n = Db.scalar(c, "SELECT COUNT(*) FROM dbo.Events");
            return n == ROWS ? ms : -n;
        }
    }
    static void bind(PreparedStatement ps, int i) throws SQLException {
        ps.setInt(1, i); ps.setInt(2, i % 50); ps.setString(3, "event-" + i);
    }

    static void pool(int poolSize, long connTimeoutMs, int tasks) throws Exception {
        HikariConfig cfg = new HikariConfig();
        cfg.setJdbcUrl(Db.url("LabJava", null)); cfg.setUsername("sa"); cfg.setPassword(Db.password);
        cfg.setMaximumPoolSize(poolSize); cfg.setConnectionTimeout(connTimeoutMs);
        try (HikariDataSource ds = new HikariDataSource(cfg)) {
            try (Connection warm = ds.getConnection()) { Db.exec(warm, "SELECT 1"); }
            AtomicInteger ok = new AtomicInteger(), timedOut = new AtomicInteger();
            AtomicLong maxWaitMs = new AtomicLong();
            long t0 = System.nanoTime();
            try (ExecutorService ex = Executors.newVirtualThreadPerTaskExecutor()) {
                for (int i = 0; i < tasks; i++) ex.submit(() -> {
                    long w0 = System.nanoTime();
                    try (Connection c = ds.getConnection()) {
                        maxWaitMs.accumulateAndGet((System.nanoTime() - w0) / 1_000_000, Math::max);
                        Db.exec(c, "WAITFOR DELAY '00:00:00.200'");   // a 200 ms query
                        ok.incrementAndGet();
                    } catch (SQLException e) { timedOut.incrementAndGet(); }
                    return null;
                });
            }
            Db.out("pool|size=" + poolSize + "|connection_timeout_ms=" + connTimeoutMs + "|tasks=" + tasks + "|ok=" + ok + "|timed_out=" + timedOut
                + "|max_wait_ms=" + maxWaitMs + "|total_ms=" + (System.nanoTime() - t0) / 1_000_000);
        }
    }

    public static void main(String[] a) throws Exception {
        Db.readPassword();
        try (Connection c = Db.open("master", null)) {
            Db.exec(c, "IF DB_ID('LabJava') IS NULL CREATE DATABASE LabJava");
        }
        try (Connection c = Db.open("LabJava", null)) {
            Db.exec(c, "IF OBJECT_ID('dbo.Events') IS NULL CREATE TABLE dbo.Events(Id INT PRIMARY KEY, Tenant INT NOT NULL, Payload VARCHAR(50) NOT NULL)");
        }
        for (int round = 0; round < 2; round++) {
            for (String[] m : new String[][]{{"autocommit_row_by_row", null}, {"one_transaction_row_by_row", null}, {"batch_1000", null},
                                              {"bulkcopy_batch_1000", "useBulkCopyForBatchInsert=true"}}) {
                Db.out("insert|round=" + round + "|mode=" + m[0] + "|rows=" + ROWS + "|ms=" + insert(m[0], m[1]));
            }
        }
        pool(10, 30_000, 100);    // 100 queries of 200 ms through 10 connections: ~10 waves
        pool(10, 500, 100);       // same, but callers give up after 500 ms of waiting
    }
}
