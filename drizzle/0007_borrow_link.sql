ALTER TABLE "transactions" ADD COLUMN "borrow_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_borrow_id_borrows_id_fk" FOREIGN KEY ("borrow_id") REFERENCES "public"."borrows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_borrow_idx" ON "transactions" USING btree ("borrow_id");