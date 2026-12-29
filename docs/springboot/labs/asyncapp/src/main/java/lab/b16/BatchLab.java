package lab.b16;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import lab.Lab;
import org.springframework.aop.framework.AopProxyUtils;
import org.springframework.batch.core.job.Job;
import org.springframework.batch.core.job.JobExecution;
import org.springframework.batch.core.job.builder.JobBuilder;
import org.springframework.batch.core.job.parameters.JobParameters;
import org.springframework.batch.core.job.parameters.JobParametersBuilder;
import org.springframework.batch.core.launch.JobOperator;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.batch.core.step.Step;
import org.springframework.batch.core.step.builder.StepBuilder;
import org.springframework.batch.infrastructure.item.file.builder.FlatFileItemReaderBuilder;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;

/**
 * B16: Spring Batch 6.1 under Spring Boot 4.2. A CSV import (100 lines, chunk size 10) fails on line 57; the
 * "process" is then restarted (a new application context on the same database) and the job is started again with
 * the same parameters, then a third time after it completed. Once with the JDBC job repository
 * (spring-boot-starter-batch-jdbc) and once with the in-memory one (Boot's BatchJdbcAutoConfiguration excluded,
 * which is what spring-boot-starter-batch alone gives). Also: Boot runs the job on startup unless told not to.
 */
public class BatchLab {
    static volatile int failOn = -1;
    static final AtomicInteger PROCESSED = new AtomicInteger();
    static String csv;

    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class JobApp {
        @Bean
        Job importJob(JobRepository repo, Step load) {
            return new JobBuilder("importJob", repo).start(load).build();
        }

        @Bean
        Step load(JobRepository repo, PlatformTransactionManager tm, JdbcTemplate jdbc, @Value("${lab.csv}") String file) {
            return new StepBuilder("load", repo).<String, String>chunk(10).transactionManager(tm)
                    .reader(new FlatFileItemReaderBuilder<String>().name("csv").resource(new FileSystemResource(file))
                            .lineMapper((line, n) -> line).build())
                    .processor(item -> {
                        PROCESSED.incrementAndGet();
                        if (Integer.parseInt(item) == failOn) throw new IllegalStateException("bad row " + item);
                        return item;
                    })
                    .writer(chunk -> {
                        for (String s : chunk) jdbc.update("insert into dst(id) values (?)", Integer.parseInt(s));
                    })
                    .build();
        }
    }

    public static void main(String[] args) throws Exception {
        Path file = Path.of("/tmp/b16.csv");
        Files.writeString(file, IntStream.rangeClosed(1, 100).mapToObj(Integer::toString).collect(Collectors.joining("\n")) + "\n");
        csv = file.toString();
        restart("jdbc");
        restart("memory");
        startupRun();
    }

    static String[] props(String mode, String... extra) {
        List<String> p = new ArrayList<>(List.of("spring.datasource.url=jdbc:h2:mem:b16" + mode + ";DB_CLOSE_DELAY=-1",
                "spring.sql.init.mode=always", "spring.sql.init.schema-locations=classpath:b16.sql", "lab.csv=" + csv));
        if (mode.equals("memory")) p.add("spring.autoconfigure.exclude=org.springframework.boot.batch.jdbc.autoconfigure.BatchJdbcAutoConfiguration");
        p.addAll(List.of(extra));
        return p.toArray(String[]::new);
    }

    static JobParameters params() {
        return new JobParametersBuilder().addString("file", csv).addString("run.date", "2026-12-29").toJobParameters();
    }

    /** Starts the job; returns "STATUS processed=N" or the exception's simple name. */
    static String run(ConfigurableApplicationContext ctx) {
        PROCESSED.set(0);
        try {
            JobExecution e = ctx.getBean(JobOperator.class).start(ctx.getBean(Job.class), params());
            return e.getStatus() + "_processed_" + PROCESSED.get();
        } catch (Exception e) {
            return e.getClass().getSimpleName();
        }
    }

    static int rows(ConfigurableApplicationContext ctx) {
        return ctx.getBean(JdbcTemplate.class).queryForObject("select count(*) from dst", Integer.class);
    }

    static void restart(String mode) {
        failOn = 57;
        ConfigurableApplicationContext first = Lab.start("B16 restart", Lab.app(JobApp.class, props(mode)));
        if (first == null) return;
        String repo = AopProxyUtils.ultimateTargetClass(first.getBean(JobRepository.class)).getSimpleName();
        String run1 = run(first);
        int rows1 = rows(first);
        first.close();
        // the "process" restarts: a new application context on the same database
        failOn = -1;
        ConfigurableApplicationContext second = Lab.start("B16 restart", Lab.app(JobApp.class, props(mode)));
        if (second == null) return;
        String run2 = run(second);
        int rows2 = rows(second);
        String run3 = run(second);
        int rows3 = rows(second);
        int distinct = second.getBean(JdbcTemplate.class).queryForObject("select count(distinct id) from dst", Integer.class);
        second.close();
        System.out.println("B16 restart repository=" + mode + " job_repository=" + repo + " lines=100 chunk=10 fail_on_line=57"
                + " run1=" + run1 + " rows_after_run1=" + rows1 + " run2_same_params_after_restart=" + run2 + " rows_after_run2=" + rows2
                + " run3_same_params=" + run3 + " rows_after_run3=" + rows3 + " distinct_ids=" + distinct);
    }

    static void startupRun() {
        failOn = -1;
        PROCESSED.set(0);
        ConfigurableApplicationContext ctx = Lab.start("B16 startup", Lab.app(JobApp.class, props("startup", "spring.batch.job.enabled=true")));
        if (ctx == null) return;
        System.out.println("B16 startup spring_batch_job_enabled=default(true) rows_right_after_startup=" + rows(ctx)
                + " processed_during_startup=" + PROCESSED.get());
        ctx.close();
    }
}
