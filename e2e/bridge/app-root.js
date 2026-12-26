/* global document, window */
// A page that forgot a line: the root alone, and a tag that goes around a chat. 1.x draws it, 2.0 says what to write.
import '@aparte/kit/styles.css';
import '@aparte/core';
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
document.body.innerHTML = '<div style="height:400px"><aparte-chat></aparte-chat></div><aparte-suggestions suggestions=\'["One"]\'></aparte-suggestions>';
window.bridge = {};
