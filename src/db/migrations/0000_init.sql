CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text,
	`draft_batch_id` text,
	`draft_entry_id` text,
	`file_path` text NOT NULL,
	`thumb_path` text NOT NULL,
	`mime` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`draft_batch_id`) REFERENCES `voice_batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "att_draft_pair" CHECK(("attachments"."draft_batch_id" is null) = ("attachments"."draft_entry_id" is null)),
	CONSTRAINT "att_one_target" CHECK("attachments"."transaction_id" is null or "attachments"."draft_batch_id" is null),
	CONSTRAINT "att_size" CHECK(typeof("attachments"."size_bytes") = 'integer' and "attachments"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE INDEX `att_tx` ON `attachments` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `att_draft` ON `attachments` (`draft_batch_id`,`draft_entry_id`);--> statement-breakpoint
CREATE INDEX `att_deleted` ON `attachments` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "budget_amount" CHECK(typeof("budgets"."amount_minor") = 'integer' and "budgets"."amount_minor" between 1 and 100000000000000),
	CONSTRAINT "budget_currency" CHECK(length("budgets"."currency") = 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_category` ON `budgets` (`category_id`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`parent_id` text,
	`icon` text NOT NULL,
	`color` text NOT NULL,
	`kind` text NOT NULL,
	`keywords_json` text NOT NULL,
	`sort_order` integer NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_name_len" CHECK(length("categories"."name") between 1 and 40),
	CONSTRAINT "categories_kind" CHECK("categories"."kind" in ('expense','income'))
);
--> statement-breakpoint
CREATE INDEX `categories_parent` ON `categories` (`parent_id`);--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate_decimal` text NOT NULL,
	`effective_from` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "rate_from" CHECK(length("exchange_rates"."from_currency") = 3),
	CONSTRAINT "rate_to" CHECK(length("exchange_rates"."to_currency") = 3),
	CONSTRAINT "rate_pair" CHECK("exchange_rates"."from_currency" <> "exchange_rates"."to_currency"),
	CONSTRAINT "rate_from_fmt" CHECK(("exchange_rates"."effective_from" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and date("exchange_rates"."effective_from") is "exchange_rates"."effective_from")),
	CONSTRAINT "rate_decimal_fmt" CHECK(length("exchange_rates"."rate_decimal") <= 25 and "exchange_rates"."rate_decimal" glob '[0-9]*' and "exchange_rates"."rate_decimal" glob '*[1-9]*'
    and "exchange_rates"."rate_decimal" not glob '*[^0-9.]*' and "exchange_rates"."rate_decimal" not glob '*.*.*' and "exchange_rates"."rate_decimal" not glob '*.')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_unique` ON `exchange_rates` (`from_currency`,`to_currency`,`effective_from`);--> statement-breakpoint
CREATE TABLE `learned_terms` (
	`id` text PRIMARY KEY NOT NULL,
	`term` text NOT NULL,
	`kind` text NOT NULL,
	`category_id` text,
	`person_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "learned_len" CHECK(length("learned_terms"."term") between 1 and 60),
	CONSTRAINT "learned_target" CHECK(("learned_terms"."kind" = 'category' and "learned_terms"."category_id" is not null and "learned_terms"."person_id" is null) or ("learned_terms"."kind" = 'person' and "learned_terms"."person_id" is not null and "learned_terms"."category_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learned_unique` ON `learned_terms` (`term`,`kind`);--> statement-breakpoint
CREATE TABLE `loan_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`repayment_id` text NOT NULL,
	`loan_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`repayment_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`loan_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "alloc_amount" CHECK(typeof("loan_allocations"."amount_minor") = 'integer' and "loan_allocations"."amount_minor" between 1 and 100000000000000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alloc_pair` ON `loan_allocations` (`repayment_id`,`loan_id`);--> statement-breakpoint
CREATE INDEX `alloc_loan` ON `loan_allocations` (`loan_id`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`aliases_json` text NOT NULL,
	`phone` text,
	`notes` text,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "people_name_len" CHECK(length("people"."name") between 1 and 60),
	CONSTRAINT "people_phone_len" CHECK("people"."phone" is null or length("people"."phone") <= 24),
	CONSTRAINT "people_notes_len" CHECK("people"."notes" is null or length("people"."notes") <= 500)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`category_id` text,
	`person_id` text,
	`source_name` text,
	`date` text NOT NULL,
	`note` text,
	`batch_id` text,
	`origin` text NOT NULL,
	`due_date` text,
	`reminder_at` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `voice_batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tx_amount" CHECK(typeof("transactions"."amount_minor") = 'integer' and "transactions"."amount_minor" between 1 and 100000000000000),
	CONSTRAINT "tx_currency" CHECK(length("transactions"."currency") = 3),
	CONSTRAINT "tx_type_value" CHECK("transactions"."type" in ('expense','income','loan_given','loan_taken','repayment_in','repayment_out')),
	CONSTRAINT "tx_origin" CHECK("transactions"."origin" in ('voice','manual')),
	CONSTRAINT "tx_date_fmt" CHECK(("transactions"."date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and date("transactions"."date") is "transactions"."date")),
	CONSTRAINT "tx_due_fmt" CHECK("transactions"."due_date" is null or ("transactions"."due_date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and date("transactions"."due_date") is "transactions"."due_date")),
	CONSTRAINT "tx_note_len" CHECK("transactions"."note" is null or length("transactions"."note") <= 500),
	CONSTRAINT "tx_source_len" CHECK("transactions"."source_name" is null or length("transactions"."source_name") <= 60),
	CONSTRAINT "tx_person_required" CHECK("transactions"."type" in ('expense','income') or "transactions"."person_id" is not null)
);
--> statement-breakpoint
CREATE INDEX `tx_date` ON `transactions` (`date`,`id`);--> statement-breakpoint
CREATE INDEX `tx_category` ON `transactions` (`category_id`,`date`);--> statement-breakpoint
CREATE INDEX `tx_person` ON `transactions` (`person_id`,`date`);--> statement-breakpoint
CREATE INDEX `tx_type` ON `transactions` (`type`,`date`);--> statement-breakpoint
CREATE INDEX `tx_batch` ON `transactions` (`batch_id`);--> statement-breakpoint
CREATE INDEX `tx_deleted` ON `transactions` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `voice_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`transcript` text NOT NULL,
	`audio_path` text,
	`audio_expires_at` integer,
	`audio_deleted_at` integer,
	`parser_version` text NOT NULL,
	`status` text NOT NULL,
	`draft_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "batches_len" CHECK(length("voice_batches"."transcript") <= 20000),
	CONSTRAINT "batches_status_value" CHECK("voice_batches"."status" in ('draft','saved','undone'))
);
--> statement-breakpoint
CREATE INDEX `batches_status` ON `voice_batches` (`status`);