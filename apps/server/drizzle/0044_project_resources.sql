ALTER TABLE "monitor_samples" ADD COLUMN "project_cpu" real;--> statement-breakpoint
ALTER TABLE "monitor_samples" ADD COLUMN "project_mem" bigint;--> statement-breakpoint
ALTER TABLE "monitor_samples" ADD COLUMN "compiler_core_pct" real;