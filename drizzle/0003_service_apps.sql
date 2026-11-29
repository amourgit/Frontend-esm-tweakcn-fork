ALTER TABLE "oauth_token" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_app" ADD COLUMN "is_service" boolean DEFAULT false NOT NULL;