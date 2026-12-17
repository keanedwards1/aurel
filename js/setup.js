// Runs before any other module touches three: we author every colour in display (sRGB) space.
import * as THREE from 'three';
THREE.ColorManagement.enabled = false;
