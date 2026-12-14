CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`low_balance_floor_millimes` integer,
	`budget_alert_pct` integer,
	`floor_alert_armed` integer DEFAULT 1 NOT NULL,
	`budget_alert_armed` integer DEFAULT 1 NOT NULL,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "chk_accounts_kind" CHECK("accounts"."kind" IN ('main', 'project')),
	CONSTRAINT "chk_accounts_budget_pct" CHECK("accounts"."budget_alert_pct" IS NULL OR ("accounts"."budget_alert_pct" >= 1 AND "accounts"."budget_alert_pct" <= 100)),
	CONSTRAINT "chk_accounts_main_not_archived" CHECK("accounts"."kind" != 'main' OR "accounts"."archived_at" IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_slug_unique` ON `accounts` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_accounts_single_main` ON `accounts` (`kind`) WHERE "accounts"."kind" = 'main';--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`sha256` text NOT NULL,
	`relative_path` text NOT NULL,
	`mime_type` text DEFAULT 'image/jpeg' NOT NULL,
	`byte_size` integer NOT NULL,
	`ocr_raw_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_transaction_id_unique` ON `attachments` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_att_tx` ON `attachments` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_att_sha256` ON `attachments` (`sha256`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`custom_label` text,
	`icon_key` text NOT NULL,
	`kind` text NOT NULL,
	`is_default` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chk_categories_kind" CHECK("categories"."kind" IN ('expense', 'income', 'both'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);--> statement-breakpoint
CREATE TABLE `fx_rate_cache` (
	`pair` text PRIMARY KEY NOT NULL,
	`rate_micros` integer NOT NULL,
	`provider` text NOT NULL,
	`fetched_at` text NOT NULL,
	CONSTRAINT "chk_fx_pair" CHECK("fx_rate_cache"."pair" IN ('USD_TND', 'EUR_TND')),
	CONSTRAINT "chk_fx_rate_pos" CHECK("fx_rate_cache"."rate_micros" > 0)
);
--> statement-breakpoint
CREATE TABLE `recurring_bills` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`account_id` text NOT NULL,
	`category_id` text,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`cadence` text NOT NULL,
	`weekday` integer,
	`day_of_month` integer,
	`month_of_year` integer,
	`reminder_time_local` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`last_paid_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_bills_amount_pos" CHECK("recurring_bills"."amount_minor" > 0),
	CONSTRAINT "chk_bills_currency" CHECK("recurring_bills"."currency" IN ('TND', 'USD', 'EUR')),
	CONSTRAINT "chk_bills_cadence" CHECK("recurring_bills"."cadence" IN ('weekly', 'monthly', 'yearly')),
	CONSTRAINT "chk_bills_weekday" CHECK("recurring_bills"."weekday" IS NULL OR ("recurring_bills"."weekday" >= 1 AND "recurring_bills"."weekday" <= 7)),
	CONSTRAINT "chk_bills_day_of_month" CHECK("recurring_bills"."day_of_month" IS NULL OR ("recurring_bills"."day_of_month" >= 1 AND "recurring_bills"."day_of_month" <= 31)),
	CONSTRAINT "chk_bills_month_of_year" CHECK("recurring_bills"."month_of_year" IS NULL OR ("recurring_bills"."month_of_year" >= 1 AND "recurring_bills"."month_of_year" <= 12))
);
--> statement-breakpoint
CREATE INDEX `idx_bills_account` ON `recurring_bills` (`account_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`entry_type` text NOT NULL,
	`transfer_group_id` text,
	`original_amount_minor` integer NOT NULL,
	`original_currency` text NOT NULL,
	`currency_exponent` integer NOT NULL,
	`tnd_amount_millimes` integer NOT NULL,
	`fx_status` text NOT NULL,
	`fx_rate_micros` integer,
	`fx_provider` text,
	`fx_rate_at` text,
	`category_id` text,
	`place_name` text,
	`supplier_name` text,
	`note` text DEFAULT '' NOT NULL,
	`capture_source` text NOT NULL,
	`raw_input_text` text DEFAULT '' NOT NULL,
	`occurred_at_utc_ms` integer NOT NULL,
	`occurred_local_date` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_tx_entry_type" CHECK("transactions"."entry_type" IN ('expense', 'income', 'transfer_out', 'transfer_in', 'opening_balance')),
	CONSTRAINT "chk_tx_orig_amount_pos" CHECK("transactions"."original_amount_minor" > 0),
	CONSTRAINT "chk_tx_tnd_amount_pos" CHECK("transactions"."tnd_amount_millimes" > 0),
	CONSTRAINT "chk_tx_currency" CHECK("transactions"."original_currency" IN ('TND', 'USD', 'EUR')),
	CONSTRAINT "chk_tx_exponent" CHECK("transactions"."currency_exponent" IN (2, 3)),
	CONSTRAINT "chk_tx_fx_status" CHECK("transactions"."fx_status" IN ('native', 'settled', 'provisional', 'manual_override')),
	CONSTRAINT "chk_tx_capture_source" CHECK("transactions"."capture_source" IN ('chat', 'voice', 'ocr', 'manual', 'recurring')),
	CONSTRAINT "chk_tx_transfer_tnd_native" CHECK(("transactions"."entry_type" NOT IN ('transfer_out', 'transfer_in')) OR ("transactions"."original_currency" = 'TND' AND "transactions"."fx_status" = 'native' AND "transactions"."transfer_group_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_tx_balance` ON `transactions` (`account_id`,`entry_type`,`tnd_amount_millimes`);--> statement-breakpoint
CREATE INDEX `idx_tx_analytics_time` ON `transactions` (`occurred_local_date`,`entry_type`,`account_id`,`tnd_amount_millimes`);--> statement-breakpoint
CREATE INDEX `idx_tx_chrono` ON `transactions` (`occurred_at_utc_ms`);--> statement-breakpoint
CREATE INDEX `idx_tx_fx_status` ON `transactions` (`fx_status`);--> statement-breakpoint
CREATE INDEX `idx_tx_transfer_group` ON `transactions` (`transfer_group_id`);--> statement-breakpoint
CREATE INDEX `idx_tx_place` ON `transactions` (`place_name`);--> statement-breakpoint
CREATE INDEX `idx_tx_supplier` ON `transactions` (`supplier_name`);