// Both values are public by design: the rules in supabase/schema.sql protect each person's data.
// Never put a secret or service_role key here.
// While these are empty, the app runs without accounts and saves in the browser only.
window.APP_CONFIG = {
  supabaseUrl: '',
  supabaseKey: '',
  providers: ['google', 'github'] // only the ones switched on in Supabase are shown
};
