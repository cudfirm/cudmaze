/* Runs before first paint to avoid a theme flash. */
(function(){try{var t=localStorage.getItem('cm_theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;}catch(e){}})();
