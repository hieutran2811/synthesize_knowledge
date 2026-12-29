// J23: java.time behaviour that decides correctness: DST gaps and overlaps, Period vs Duration,
// week-based year, formatter thread safety, default zone, historical offsets, clock precision.
import java.text.SimpleDateFormat;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.zone.ZoneRulesProvider;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class TimeLab {
    public static void main(String[] args) throws Exception {
        System.out.println("zone|system_default=" + ZoneId.systemDefault() + "|tz_env=" + System.getenv("TZ")
                + "|tzdata=" + ZoneRulesProvider.getVersions("Asia/Ho_Chi_Minh").lastKey()
                + "|java=" + System.getProperty("java.runtime.version"));
        if (args.length > 0 && args[0].equals("zone-only")) return;

        ZoneId ny = ZoneId.of("America/New_York");
        ZonedDateTime gap = ZonedDateTime.of(LocalDate.of(2026, 3, 8), LocalTime.of(2, 30), ny);
        ZonedDateTime overlap = ZonedDateTime.of(LocalDate.of(2026, 11, 1), LocalTime.of(1, 30), ny);
        System.out.println("dst|gap_0230_becomes=" + gap.toLocalTime() + gap.getOffset() + "|overlap_0130_default=" + overlap.getOffset()
                + "|overlap_later=" + overlap.withLaterOffsetAtOverlap().getOffset()
                + "|gap_valid_offsets=" + ny.getRules().getValidOffsets(LocalDateTime.of(2026, 3, 8, 2, 30)).size()
                + "|overlap_valid_offsets=" + ny.getRules().getValidOffsets(LocalDateTime.of(2026, 11, 1, 1, 30)).size());

        ZonedDateTime noon = ZonedDateTime.of(LocalDate.of(2026, 3, 7), LocalTime.NOON, ny);
        System.out.println("period_vs_duration|plusDays_1=" + noon.plusDays(1).toLocalDateTime() + "|plusHours_24=" + noon.plusHours(24).toLocalDateTime()
                + "|hours_between_noon_and_next_noon=" + Duration.between(noon, noon.plusDays(1)).toHours()
                + "|jan31_plus_1_month=" + LocalDate.of(2026, 1, 31).plusMonths(1)
                + "|feb29_2026=" + attempt(() -> LocalDate.of(2026, 2, 29)));

        LocalDate dec28 = LocalDate.of(2026, 12, 28);
        System.out.println("week_year|date=" + dec28 + "|yyyy=" + dec28.format(DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.US))
                + "|YYYY_US=" + dec28.format(DateTimeFormatter.ofPattern("YYYY-MM-dd", Locale.US))
                + "|YYYY_vi=" + dec28.format(DateTimeFormatter.ofPattern("YYYY-MM-dd", Locale.forLanguageTag("vi-VN")))
                + "|dec31_YYYY_vi=" + LocalDate.of(2026, 12, 31).format(DateTimeFormatter.ofPattern("YYYY-MM-dd", Locale.forLanguageTag("vi-VN"))));
        // 'Y' follows WeekFields.of(locale): first day of week and minimal days in the first week.
        for (Locale loc : new Locale[]{Locale.US, Locale.UK, Locale.forLanguageTag("vi-VN")}) {
            java.time.temporal.WeekFields wf = java.time.temporal.WeekFields.of(loc);
            DateTimeFormatter f = DateTimeFormatter.ofPattern("YYYY-MM-dd", loc);
            System.out.println("week_fields|locale=" + loc.toLanguageTag() + "|first_day=" + wf.getFirstDayOfWeek() + "|minimal_days=" + wf.getMinimalDaysInFirstWeek()
                    + "|dec15_2026=" + LocalDate.of(2026, 12, 15).format(f) + "|dec28_2026=" + dec28.format(f)
                    + "|jan01_2027=" + LocalDate.of(2027, 1, 1).format(f) + "|jan03_2027=" + LocalDate.of(2027, 1, 3).format(f));
        }

        // Shared formatter used by 8 threads to parse 8 distinct dates, 20,000 times each.
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd");
        DateTimeFormatter dtf = DateTimeFormatter.ofPattern("yyyy-MM-dd");
        AtomicInteger sdfWrong = new AtomicInteger(), sdfThrew = new AtomicInteger(), dtfWrong = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        for (int t = 0; t < 8; t++) {
            String text = "2026-0" + (t + 1) + "-1" + t;
            LocalDate expected = LocalDate.parse(text);
            pool.submit(() -> {
                for (int i = 0; i < 20_000; i++) {
                    try {
                        Date d = sdf.parse(text);
                        if (!new SimpleDateFormat("yyyy-MM-dd").format(d).equals(text)) sdfWrong.incrementAndGet();
                    } catch (Exception e) { sdfThrew.incrementAndGet(); }
                    if (!LocalDate.parse(text, dtf).equals(expected)) dtfWrong.incrementAndGet();
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(2, TimeUnit.MINUTES);
        System.out.println("shared_formatter|parses_per_formatter=160000|simpledateformat_wrong=" + sdfWrong.get()
                + "|simpledateformat_threw=" + sdfThrew.get() + "|datetimeformatter_wrong=" + dtfWrong.get());

        Instant now = Instant.now();
        ZoneId hcm = ZoneId.of("Asia/Ho_Chi_Minh");
        System.out.println("same_instant|utc_local=" + LocalDateTime.ofInstant(now, ZoneId.of("UTC")).getHour()
                + "|hcm_local=" + LocalDateTime.ofInstant(now, hcm).getHour()
                + "|hcm_offset_1970=" + hcm.getRules().getOffset(Instant.parse("1970-01-01T00:00:00Z"))
                + "|hcm_offset_1976=" + hcm.getRules().getOffset(Instant.parse("1976-01-01T00:00:00Z"))
                + "|hcm_offset_2026=" + hcm.getRules().getOffset(Instant.parse("2026-06-01T00:00:00Z"))
                + "|hcm_has_dst_rules_now=" + !hcm.getRules().getTransitionRules().isEmpty());

        int subMicro = 0, samples = 10_000;
        for (int i = 0; i < samples; i++) if (Instant.now().getNano() % 1000 != 0) subMicro++;
        System.out.println("precision|samples=" + samples + "|with_sub_microsecond_digits=" + subMicro);

        Date shared = new Date(0);
        Date alias = shared;
        alias.setTime(86_400_000L);
        System.out.println("legacy_date|mutable_through_alias=" + (shared.getTime() == 86_400_000L)
                + "|epoch_toString=" + new Date(0));
    }

    static String attempt(Runnable r) {
        try { r.run(); return "ok"; } catch (RuntimeException e) { return e.getClass().getSimpleName(); }
    }
}
