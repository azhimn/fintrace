ALTER TABLE "envelopes" ADD COLUMN "is_savings" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "envelopes" ADD COLUMN "goal" bigint;--> statement-breakpoint
ALTER TABLE "envelopes" ADD COLUMN "goal_date" date;