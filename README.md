# Habits and tasks

A habit tracker, to-do list and link collection with no build step.

Live site: https://habit-tracker-blush-six.vercel.app

People can sign up by email or a social account, and their habits and tasks are saved to a Supabase database. They can also continue without an account, which saves in that browser only.

## Set up accounts

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. Put the project URL and publishable key in `config.js`. Never put a secret key there.
3. Under Authentication, set the site URL, and switch on the social providers you want.
4. Deploy the `link-preview` Edge Function from `supabase/functions`. It finds the picture and title for saved links.
5. Set up custom SMTP, so confirmation and password reset emails reach everyone.

While `config.js` is empty, the app runs without accounts.

`supabase.js` is an unmodified copy of `@supabase/supabase-js` 2.119.2 (MIT).

## Deploys

Every push to `main` deploys to Vercel through `.github/workflows/deploy.yml`. It needs a repository secret named `VERCEL_TOKEN`. New site files must be added to its copy step.
