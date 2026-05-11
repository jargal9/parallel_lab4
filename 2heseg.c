/*
 * heat_mpi.c — 1D Дулааны тархалт (Heat Diffusion) MPI ашиглан
 * F.CSM306 Параллел ба Хуваарилагдсан тооцоолол — Лаб №4 II хэсэг
 *
 * Хөрвүүлэх:  mpicc -O2 -o heat_mpi heat_mpi.c -lm
 * Ажиллуулах: mpirun -n 4 ./heat_mpi 100
 *             mpirun -n 4 ./heat_mpi 1000
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <mpi.h>

/* ── Тогтмолууд ──────────────────────────────────────────── */
#define N        4096       /* Нийт цэгийн тоо                */
#define C        0.25       /* Дулаан дамжуулалтын коэффициент */
#define HEAT_SRC 100.0      /* Зүүн захын дулаан (Rank 0)     */

int main(int argc, char *argv[])
{
    /* ── MPI эхлүүлэх ──────────────────────────────────── */
    MPI_Init(&argc, &argv);

    int rank, size;
    MPI_Comm_rank(MPI_COMM_WORLD, &rank);
    MPI_Comm_size(MPI_COMM_WORLD, &size);

    /* Цаг хугацааны алхамын тоо — command line-с авна */
    int steps = 100;
    if (argc > 1) steps = atoi(argv[1]);

    if (rank == 0) {
        printf("=== 1D Дулааны тархалт (MPI) ===\n");
        printf("Нийт цэг   : %d\n", N);
        printf("Процессын тоо: %d\n", size);
        printf("Алхамын тоо : %d\n", steps);
        printf("Коэффициент : %.2f\n", C);
        printf("================================\n");
    }

    /* ── Хуваарилалт: процесс бүр local_n цэг хариуцна ── */
    int local_n = N / size;          /* 4096 / 4 = 1024            */
    int start   = rank * local_n;    /* Энэ процессийн эхний индекс */

    /*
     * Ghost cell (сүүдэр нүд) нэмнэ:
     *   left_ghost  — зүүн хөршийн баруун захын утга
     *   right_ghost — баруун хөршийн зүүн захын утга
     *
     * Массивын бүтэц:
     *   current[0]         = left_ghost
     *   current[1..local_n]= өөрийн цэгүүд
     *   current[local_n+1] = right_ghost
     */
    int buf_size = local_n + 2;
    double *current = (double *)calloc(buf_size, sizeof(double));
    double *next    = (double *)calloc(buf_size, sizeof(double));

    if (!current || !next) {
        fprintf(stderr, "[Rank %d] Санах ой хуваарилах алдаа\n", rank);
        MPI_Abort(MPI_COMM_WORLD, 1);
    }

    /* ── Эхний температур оноох ────────────────────────── */
    /* Бүх цэг 0.0, зөвхөн Rank 0-ийн хамгийн зүүн цэг 100.0 */
    for (int i = 0; i < buf_size; i++) current[i] = 0.0;

    if (rank == 0) {
        current[1] = HEAT_SRC;   /* current[1] = өөрийн 0-р цэг */
    }

    /* ── Зэргэлдээ процессуудын rank ───────────────────── */
    int left_rank  = (rank > 0)        ? rank - 1 : MPI_PROC_NULL;
    int right_rank = (rank < size - 1) ? rank + 1 : MPI_PROC_NULL;

    double t_start = MPI_Wtime();

    /* ══════════════════════════════════════════════════════
     * Үндсэн давталт
     * ══════════════════════════════════════════════════════ */
    for (int step = 0; step < steps; step++) {

        /* ── 1. Boundary утга солилцох (ghost cell update) ─
         *
         * Хэлбэр:
         *   Rank k нь:
         *     • current[1]       (зүүн зах) → зүүн хөршид (Rank k-1) илгээнэ
         *     • current[local_n] (баруун зах)→ баруун хөршид (Rank k+1) илгээнэ
         *   Хүлээн авах:
         *     • left_ghost  ← Rank k-1-ийн current[local_n]
         *     • right_ghost ← Rank k+1-ийн current[1]
         *
         * Deadlock-аас зайлсхийхийн тулд Sendrecv ашиглана
         */

        /* Зүүн хөрштэй солилцох */
        MPI_Sendrecv(
            &current[1],         1, MPI_DOUBLE, left_rank,  0,  /* илгээх  */
            &current[local_n+1], 1, MPI_DOUBLE, right_rank, 0,  /* хүлээх */
            MPI_COMM_WORLD, MPI_STATUS_IGNORE
        );

        /* Баруун хөрштэй солилцох */
        MPI_Sendrecv(
            &current[local_n],   1, MPI_DOUBLE, right_rank, 1,  /* илгээх  */
            &current[0],         1, MPI_DOUBLE, left_rank,  1,  /* хүлээх */
            MPI_COMM_WORLD, MPI_STATUS_IGNORE
        );

        /* ── 2. Шинэ температур тооцоолох (FDM) ───────── */
        for (int i = 1; i <= local_n; i++) {
            int gi = start + (i - 1);   /* Глобал индекс */

            /* Зүүн зах тогтмол (Rank 0, цэг 0) */
            if (rank == 0 && i == 1) {
                next[i] = HEAT_SRC;
                continue;
            }

            /* Баруун зах: дулаан алдагдахгүй (Neumann BC = 0 flux) */
            if (rank == size - 1 && i == local_n) {
                next[i] = current[i];
                continue;
            }

            /* Дотоод цэгүүд: FDM томьёо */
            next[i] = current[i]
                    + C * (current[i-1] - 2.0 * current[i] + current[i+1]);
        }

        /* ── 3. Массив шинэчлэх ────────────────────────── */
        double *tmp = current;
        current     = next;
        next        = tmp;
    }

    double t_end = MPI_Wtime();

    /* ── Үр дүнг Rank 0 дээр нэгтгэх (MPI_Gather) ──────── */
    /*
     * Процесс бүр local_n утга хадгалж байна (ghost cell-гүй).
     * Gather хийхдээ current[1..local_n] авна.
     */
    double *local_data = &current[1];   /* ghost cell-г алгасна */

    double *global_temp = NULL;
    if (rank == 0) {
        global_temp = (double *)malloc(N * sizeof(double));
    }

    MPI_Gather(
        local_data,   local_n, MPI_DOUBLE,   /* илгээх  */
        global_temp,  local_n, MPI_DOUBLE,   /* хүлээх  */
        0, MPI_COMM_WORLD
    );

    /* ── Rank 0: output.csv файл үүсгэх ────────────────── */
    if (rank == 0) {
        char filename[64];
        sprintf(filename, "output_%d_steps.csv", steps);

        FILE *fp = fopen(filename, "w");
        if (!fp) {
            fprintf(stderr, "Файл нээх алдаа: %s\n", filename);
            MPI_Abort(MPI_COMM_WORLD, 1);
        }

        fprintf(fp, "position,temperature\n");
        for (int i = 0; i < N; i++) {
            fprintf(fp, "%d,%.6f\n", i, global_temp[i]);
        }
        fclose(fp);

        printf("\n[Rank 0] Үр дүн: %s файлд хадгалагдлаа\n", filename);
        printf("[Rank 0] Цаг  : %.4f секунд (%d алхам)\n", t_end - t_start, steps);
        printf("[Rank 0] Температур дээж:\n");
        printf("  Байрлал     0 : %.4f\n", global_temp[0]);
        printf("  Байрлал  1024 : %.4f\n", global_temp[1024]);
        printf("  Байрлал  2048 : %.4f\n", global_temp[2048]);
        printf("  Байрлал  3072 : %.4f\n", global_temp[3072]);
        printf("  Байрлал  4095 : %.4f\n", global_temp[4095]);

        free(global_temp);
    }

    free(current);
    free(next);
    MPI_Finalize();
    return 0;
}