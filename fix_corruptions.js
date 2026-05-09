const fs = require('fs');
let content = fs.readFileSync('frontend/App.js', 'utf8');

// The regex I used was /t\(['"](.*?)['"]\)/g
// It matched things like apiRequest("/profile") -> apiReques t("/profile") -> apiReques"profile translation"
// Actually, if "profile" wasn't in English, it would return "profile".
// So apiRequest("/profile") became apiReques"/profile"

// Fix common corrupted function calls
content = content.replace(/apiReques"(\/.*?)"/g, 'apiRequest("$1")');
content = content.replace(/Alert\.aler"([^"]*)"/g, 'Alert.alert("$1")');
content = content.replace(/\.spli"([^"]*)"/g, '.split("$1")');

fs.writeFileSync('frontend/App.js', content);
console.log('Fixed common corruptions.');
