/** Runs in <head> before anything is drawn: marks a browser that holds a saved sign-in, so the
 *  home page does not show a player the visitors' welcome first. Only decides what is drawn
 *  while the sign-in is checked. The name is the one Supabase's library stores it under. */
export const SAVED_SIGN_IN_SCRIPT = `try{if(Object.keys(localStorage).some(function(k){return/^sb-.+-auth-token$/.test(k)}))document.documentElement.dataset.player=""}catch{}`;
