import { registerRootComponent } from 'expo';
import './src/track'; // registers the background task before anything else runs
import App from './App';
registerRootComponent(App);
