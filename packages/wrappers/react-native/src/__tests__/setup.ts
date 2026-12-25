import { configure } from '@testing-library/react-native';

// A busy machine is slow, and no test here says that something takes less than this.
configure({ asyncUtilTimeout: 8000 });
