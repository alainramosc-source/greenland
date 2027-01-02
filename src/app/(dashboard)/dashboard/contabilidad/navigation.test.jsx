import {render,screen,fireEvent} from '@testing-library/react';
import Page from './page';
import {useContabilidad} from '@/hooks/useContabilidad';
jest.mock('@/hooks/useContabilidad',()=>({useContabilidad:jest.fn()}));
jest.mock('@/utils/supabase/client',()=>({createClient:()=>{throw Error('No consultar recepciones al abrir CSV')}}));
jest.mock('./components/FacturacionCfdiTab',()=>()=> <input aria-label="Borrador de prueba"/>);
test('Preview permite revisar CSV y regresar sin perder la captura CFDI',()=>{
  useContabilidad.mockReturnValue({access:{read:true,capture:true},holds:[],openPeriods:[],costs:[],banks:[]});
  render(<Page/>);
  fireEvent.change(screen.getByLabelText('Borrador de prueba'),{target:{value:'ejemplo'}});
  fireEvent.click(screen.getByRole('button',{name:'Pedimentos'}));
  expect(screen.getByText(/Revisar CSV de cotejo/)).toBeVisible();
  expect(screen.getByRole('button',{name:'Tesorería'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Facturación CFDI'}));
  expect(screen.getByLabelText('Borrador de prueba')).toHaveValue('ejemplo');
});
